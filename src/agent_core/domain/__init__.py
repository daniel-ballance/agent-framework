"""Everything this console is *about*. Replace this package to change the subject.

The rest of ``agent_core`` is the reusable console: block definitions, the
revisioned workspace, the A2UI projection, the core MCP tools, conversations
and the agent. It reaches into this package at five points, and borrows one
type, ``datasets.Report``, as the shape of a table:

``stack``
    The filterable, selectable collection behind the Summary, Layers and
    StackTable blocks (``Layer``, ``visible``, ``stack_model``).
``sources``
    Named data for data-bound blocks (``SOURCES``). A block's ``dataset`` is a
    key into the mapping for its component.
``pages``
    The built-in workbenches and how the navigation groups them
    (``HOME``, ``SECTIONS``, ``BUILT_INS``).
``tools``
    MCP tools that only make sense for this subject (``register``) and the
    subject-specific half of the agent prompt (``INSTRUCTIONS``).
``starters``
    The requests an empty conversation suggests, each with the level that can
    honour it (``STARTERS``).

This file imports nothing so that the modules above can be loaded in any
order. ``docs/adapting.md`` walks through replacing each one.
"""
