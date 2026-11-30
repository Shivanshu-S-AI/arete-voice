from fastapi import Request

from app.services.repository import AreteRepository
from app.services.worker import IngestionWorker


def get_repo(request: Request) -> AreteRepository:
    return request.app.state.repo


def get_worker(request: Request) -> IngestionWorker:
    return request.app.state.worker
