# GasLīightBot Project Context
A multi-agent social-deduction simulator (Among Us style) in a 5-room graph.
- Stack: Python 3.11+, pure Python + standard library for `engine/` (no heavy deps yet).
- Rooms: Cafeteria, Lab, Admin, Reactor, MedBay.
- Agents: 4 Crewmates (use A* pathfinding) + 1 Impostor.
- Logging: Every tick, sighting, move, and elimination must be logged as structured JSON.
- Conventions: Use type hints, dataclasses, and keep logic decoupled from visualization.
- Always write pytest unit tests for new modules.