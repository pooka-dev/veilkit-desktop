#[cfg(windows)]
mod winrt {
    use std::io::{self, Read};

    use serde::Serialize;
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform, ColorManagementMode,
        ExifOrientationMode,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
    use windows::Win32::Foundation::ERROR_INSUFFICIENT_BUFFER;
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};

    #[derive(Serialize)]
    struct Word {
        text: String,
        bounds: [u32; 4],
        line: usize,
        confidence: Option<f32>,
    }

    fn recognize(engine: OcrEngine) -> Result<(), Box<dyn std::error::Error>> {
        const LIMIT: usize = 64 * 1024 * 1024;
        let mut input = Vec::new();
        io::stdin()
            .take((LIMIT + 1) as u64)
            .read_to_end(&mut input)?;
        if input.len() > LIMIT || !input.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err("expected a bounded PNG".into());
        }

        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream.GetOutputStreamAt(0)?)?;
        writer.WriteBytes(&input)?;
        writer.StoreAsync()?.join()?;
        writer.DetachStream()?;
        drop(input);
        stream.Seek(0)?;
        let decoder = BitmapDecoder::CreateAsync(&stream)?.join()?;
        let width = decoder.PixelWidth()?;
        let height = decoder.PixelHeight()?;
        if width == 0 || height == 0 {
            return Err("empty image".into());
        }
        let scale =
            (f64::from(OcrEngine::MaxImageDimension()?) / f64::from(width.max(height))).min(1.0);
        let scaled_width = (f64::from(width) * scale).floor().max(1.0) as u32;
        let scaled_height = (f64::from(height) * scale).floor().max(1.0) as u32;
        let transform = BitmapTransform::new()?;
        transform.SetScaledWidth(scaled_width)?;
        transform.SetScaledHeight(scaled_height)?;
        let bitmap = decoder
            .GetSoftwareBitmapTransformedAsync(
                BitmapPixelFormat::Gray8,
                BitmapAlphaMode::Ignore,
                &transform,
                ExifOrientationMode::IgnoreExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )?
            .join()?;
        let result = engine.RecognizeAsync(&bitmap)?.join()?;
        let x_scale = f64::from(width) / f64::from(scaled_width);
        let y_scale = f64::from(height) / f64::from(scaled_height);
        let mut words = Vec::new();
        for (line, row) in result.Lines()?.into_iter().enumerate() {
            for word in row.Words()? {
                let text = word.Text()?.to_string();
                let text = text.trim();
                if text.is_empty() {
                    continue;
                }
                if text.len() > 1024 || words.len() >= 4096 {
                    return Err("OCR exceeded the output limit".into());
                }
                let rect = word.BoundingRect()?;
                let bounds = [
                    ((f64::from(rect.X) * x_scale).floor() as u32).min(width),
                    ((f64::from(rect.Y) * y_scale).floor() as u32).min(height),
                    ((f64::from(rect.X + rect.Width) * x_scale).ceil() as u32).min(width),
                    ((f64::from(rect.Y + rect.Height) * y_scale).ceil() as u32).min(height),
                ];
                if bounds[0] < bounds[2] && bounds[1] < bounds[3] {
                    words.push(Word {
                        text: text.to_owned(),
                        bounds,
                        line,
                        confidence: None,
                    });
                }
            }
        }
        let output = serde_json::to_vec(&words)?;
        if output.len() > 2 * 1024 * 1024 {
            return Err("OCR exceeded the output limit".into());
        }
        use std::io::Write;
        io::stdout().lock().write_all(&output)?;
        Ok(())
    }

    pub fn run() -> u8 {
        let mut length = 0;
        if unsafe { GetCurrentPackageFullName(&mut length, None) } != ERROR_INSUFFICIENT_BUFFER {
            return 2;
        }
        if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
            return 2;
        }
        let engine = Language::CreateLanguage(&HSTRING::from("ko-KR"))
            .and_then(|language| OcrEngine::TryCreateFromLanguage(&language));
        let code = match engine {
            Ok(engine) => u8::from(recognize(engine).is_err()),
            Err(_) => 2,
        };
        unsafe { RoUninitialize() };
        code
    }
}

fn main() -> std::process::ExitCode {
    #[cfg(windows)]
    return std::process::ExitCode::from(winrt::run());
    #[cfg(not(windows))]
    std::process::ExitCode::from(2)
}
