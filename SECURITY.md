# Security Policy

## Security Model

Agent Disk Scout is designed as a **local-only** Windows desktop utility:

- **Loopback-only server**: The local HTTP/SSE backend binds strictly to `127.0.0.1` on an ephemeral port and enforces `Host` and `Origin` header validation to mitigate DNS rebinding and cross-origin CSRF requests.
- **No telemetry or external network calls**: Scanning, SQLite inspection, report generation, and cleanup happen 100% locally on your machine.
- **Reversible cleanup by default**: Selected files and directories are moved to the **Windows Recycle Bin** via `Microsoft.VisualBasic.FileIO.FileSystem` rather than permanently deleted.
- **System path protection**: Critical system and user root directories (`C:\Windows`, `C:\Program Files`, `C:\Program Files (x86)`, `C:\Users`, `C:\ProgramData`, `%USERPROFILE%`, `%APPDATA%`, `%LOCALAPPDATA%`, `Documents`, `Desktop`, etc.) are explicitly blocked from deletion.

## Reporting a Vulnerability

If you discover a security issue (such as a path traversal, command injection, or unsafe deletion bypass), please open a private security advisory on GitHub rather than posting exploit details in a public issue.
