"""Python imports this at startup because conftest.py puts this folder on the
backend's PYTHONPATH. It moves the backend's clock by SOLIS_CLOCK_OFFSET seconds;
time keeps ticking. A failure must stop the process: Python only prints errors
from sitecustomize, and the backend would then silently run on the real date.
"""
import os
import sys

if os.environ.get("SOLIS_CLOCK_OFFSET"):
    try:
        import time

        import time_machine

        time_machine.travel(time.time() + float(os.environ["SOLIS_CLOCK_OFFSET"]), tick=True).start()
    except Exception as e:  # noqa: BLE001
        sys.stderr.write(f"fake clock failed: {e!r}\n")
        sys.stderr.flush()
        os._exit(3)
