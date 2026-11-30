import Foundation
import ImageIO
import Vision

struct Word: Encodable {
    let text: String
    let bounds: [Int]
    let line: Int
    let confidence: Float
}

func run() throws {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    let wanted = ["ko-KR", "en-US"]
    let supported = try request.supportedRecognitionLanguages()
    guard wanted.allSatisfy(supported.contains) else {
        throw CocoaError(.featureUnsupported)
    }
    request.recognitionLanguages = wanted

    let limit = 64 * 1024 * 1024
    var input = Data()
    while let chunk = try FileHandle.standardInput.read(upToCount: 64 * 1024), !chunk.isEmpty {
        guard input.count + chunk.count <= limit else {
            throw CocoaError(.fileReadCorruptFile)
        }
        input.append(chunk)
    }
    guard
        let source = CGImageSourceCreateWithData(input as CFData, nil),
        let pixels = CGImageSourceCreateImageAtIndex(source, 0, nil)
    else {
        throw CocoaError(.fileReadCorruptFile)
    }
    try VNImageRequestHandler(cgImage: pixels, orientation: .up).perform([request])
    let width = Double(pixels.width)
    let height = Double(pixels.height)
    func topLeft(_ rectangle: CGRect) -> [Int] {
        [
            max(0, Int(floor(rectangle.minX * width))),
            max(0, Int(floor((1 - rectangle.maxY) * height))),
            min(pixels.width, Int(ceil(rectangle.maxX * width))),
            min(pixels.height, Int(ceil((1 - rectangle.minY) * height))),
        ]
    }
    var words: [Word] = []
    for (index, observation) in (request.results ?? []).enumerated() {
        guard let candidate = observation.topCandidates(1).first else { continue }
        for part in candidate.string.split(whereSeparator: { $0.isWhitespace }) {
            guard words.count < 4096, part.utf8.count <= 1024 else {
                throw CocoaError(.fileReadCorruptFile)
            }
            let indexes = part.startIndex ..< part.endIndex
            guard let box = try candidate.boundingBox(for: indexes) else { continue }
            let bounds = topLeft(box.boundingBox)
            if bounds[0] >= bounds[2] || bounds[1] >= bounds[3] { continue }
            words.append(Word(text: String(part), bounds: bounds, line: index, confidence: candidate.confidence))
        }
    }
    let output = try JSONEncoder().encode(words)
    guard output.count <= 2 * 1024 * 1024 else {
        throw CocoaError(.fileReadCorruptFile)
    }
    try FileHandle.standardOutput.write(contentsOf: output)
}

do {
    try run()
} catch {
    FileHandle.standardError.write(Data("Vision OCR failed.\n".utf8))
    exit(1)
}
