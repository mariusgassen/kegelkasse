"""
EveningEventBus — in-memory SSE broadcast for evening mutations.
Publishes an "updated" signal to all connected clients when an evening changes.
Besides evenings there is a channel per club for the TV board (``tv:<club id>``).
Single-worker only (no Redis needed for this use case).
"""
import asyncio
from collections import defaultdict


class EveningEventBus:
    def __init__(self) -> None:
        self._subscribers: dict[int | str, set[asyncio.Queue]] = defaultdict(set)

    def subscribe(self, *channels: int | str) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue()
        for channel in channels:
            self._subscribers[channel].add(q)
        return q

    def unsubscribe(self, channel: int | str, q: asyncio.Queue) -> None:
        self._subscribers[channel].discard(q)

    async def publish(self, channel: int | str) -> None:
        for q in list(self._subscribers.get(channel, [])):
            await q.put("updated")


event_bus = EveningEventBus()
