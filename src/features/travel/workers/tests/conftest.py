"""Pytest configuration applied prior to test collection."""

from __future__ import annotations

import os

# Prevent OpenBLAS from reserving multi-thread virtual memory arenas on 8 GB Windows hosts.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")
