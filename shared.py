from src.agent.events import get_event_bus

async def log_event(node: str, status: str, message: str):
    """
    Logs an event by pushing it to the EventBus.
    This maintains the same signature as the original layout, but routes
    through the thread-safe EventBus instead of an asyncio Queue.
    """
    get_event_bus().push_event(
        event_type="log",
        data={
            "node": node,
            "status": status,
            "message": message
        }
    )
