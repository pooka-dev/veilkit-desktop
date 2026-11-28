import os
import sys
from contextlib import suppress

from .server import serve


def main() -> None:
    # Keep the protocol stream private so stray prints from libraries land on stderr.
    protocol = os.fdopen(os.dup(sys.stdout.fileno()), "wb")
    os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
    sys.stdout = sys.stderr
    with suppress(BrokenPipeError, KeyboardInterrupt):
        serve(sys.stdin.buffer, protocol)


if __name__ == "__main__":
    main()
