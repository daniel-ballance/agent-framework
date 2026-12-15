"""Cursor-managed Grok rejects structured output at the CLI boundary."""


# SHIM(grok): Cursor-managed inference in 2.0.15 rejects --json-schema.
# Remove when: grok >= 2.0.16 and Cursor-managed inference accepts --json-schema.
def cursor_retry(
    args: list[str], stdin: bytes, stderr: bytes
) -> tuple[list[str], bytes] | None:
    if b"outputSchema (--json-schema) does not apply to Cursor-managed" not in stderr:
        return None
    start = args.index("--json-schema")
    prompt = (
        b"Return only a JSON object with exactly three keys "
        b"tool, arguments and answer. Each value must be a string. "
        b"No markdown. " + stdin
    )
    return args[:start] + args[start + 2 :], prompt
