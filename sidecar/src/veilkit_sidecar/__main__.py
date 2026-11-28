import os
import sys
from contextlib import suppress


def main() -> None:
    # Keep the protocol stream private before importing veilkit, so any import-time output lands on stderr.
    protocol = os.fdopen(os.dup(sys.stdout.fileno()), "wb")
    os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
    sys.stdout = sys.stderr

    from .server import serve

    with suppress(BrokenPipeError, KeyboardInterrupt):
        serve(sys.stdin.buffer, protocol)


if __name__ == "__main__":
    main()
