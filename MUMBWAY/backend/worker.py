import time
from .money import tick
from .telemetry import count, tracer


def run(stop=None):
    while not stop or not stop.is_set():
        try:
            tick()
        except Exception:
            count("worker_errors")
        time.sleep(0.7)


if __name__ == "__main__":
    run()
