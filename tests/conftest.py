"""Pytest bootstrap for the Clarion suite.

The GenLayer testing suite registers its own fixtures (`direct_vm`,
`direct_deploy`) through a pytest plugin, so there is nothing to wire up here
beyond putting this directory on the path so the test modules can import the
shared helpers.
"""

import sys
from pathlib import Path

TESTS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TESTS_DIR.parent

for path in (str(TESTS_DIR), str(REPO_ROOT)):
    if path not in sys.path:
        sys.path.insert(0, path)
