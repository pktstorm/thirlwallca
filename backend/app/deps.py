from collections.abc import AsyncGenerator
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine, async_sessionmaker
from app.config import settings

# hide_parameters keeps people's details out of error messages and logs
engine = create_async_engine(settings.database_url, echo=False, hide_parameters=True)
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

# Factory for use outside FastAPI dependency injection (e.g., middleware)
async_session_factory = async_session

async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """One transaction per request.

    Always use it as Depends(get_db, scope="function"), so the commit happens
    before the answer is sent. By default FastAPI would commit afterwards, and
    a failed save would already have been reported as a success.
    """
    async with async_session() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
