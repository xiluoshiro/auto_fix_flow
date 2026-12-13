"""Asyncio-friendly bounded SSE event bus for per-run and global streams."""

from __future__ import annotations

import asyncio
import json
import threading
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any, Iterator


@dataclass(frozen=True)
class SSEEvent:
    event: str
    data: str

    def format_sse(self) -> str:
        return f"event: {self.event}\ndata: {self.data}\n\n"


class SSEEventBus:
    """In-process pub/sub bus with bounded per-subscriber queues."""

    def __init__(self, max_queue_size: int = 200) -> None:
        self._max_queue_size = max_queue_size
        self._lock = threading.Lock()
        self._run_subs: dict[str, set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[SSEEvent]]]] = {}
        self._global_subs: set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[SSEEvent]]] = set()

    @contextmanager
    def subscribe_run(self, run_id: str) -> Iterator[asyncio.Queue[SSEEvent]]:
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[SSEEvent] = asyncio.Queue(maxsize=self._max_queue_size)
        entry = (loop, queue)
        with self._lock:
            self._run_subs.setdefault(run_id, set()).add(entry)
        try:
            yield queue
        finally:
            with self._lock:
                subs = self._run_subs.get(run_id)
                if subs is not None:
                    subs.discard(entry)
                    if not subs:
                        self._run_subs.pop(run_id, None)

    @contextmanager
    def subscribe_global(self) -> Iterator[asyncio.Queue[SSEEvent]]:
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[SSEEvent] = asyncio.Queue(maxsize=self._max_queue_size)
        entry = (loop, queue)
        with self._lock:
            self._global_subs.add(entry)
        try:
            yield queue
        finally:
            with self._lock:
                self._global_subs.discard(entry)

    def _enqueue(self, loop: asyncio.AbstractEventLoop, queue: asyncio.Queue[SSEEvent], evt: SSEEvent) -> None:
        def _put() -> None:
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(evt)
            except asyncio.QueueFull:
                pass

        try:
            current_loop = asyncio.get_running_loop()
        except RuntimeError:
            current_loop = None

        if current_loop is loop:
            _put()
        elif not loop.is_closed():
            loop.call_soon_threadsafe(_put)

    def publish_run_event(self, run_id: str, event_type: str, payload: Any) -> None:
        encoded = json.dumps(payload, ensure_ascii=False)
        evt = SSEEvent(event=event_type, data=encoded)
        with self._lock:
            run_targets = list(self._run_subs.get(run_id, ()))
            global_targets = list(self._global_subs)
        for loop, queue in run_targets:
            self._enqueue(loop, queue, evt)
        for loop, queue in global_targets:
            self._enqueue(loop, queue, evt)

    def publish_global_event(self, event_type: str, payload: Any) -> None:
        encoded = json.dumps(payload, ensure_ascii=False)
        evt = SSEEvent(event=event_type, data=encoded)
        with self._lock:
            global_targets = list(self._global_subs)
        for loop, queue in global_targets:
            self._enqueue(loop, queue, evt)
