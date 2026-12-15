# Hotel Kedar Hill Enterprise Web

A static prototype of the Hotel Kedar Hill operations dashboard.

## Current prototype limits

- The app stores records in the current browser only (`localStorage`). Different staff devices do not share updates, and clearing browser storage removes the data.
- The login screen is a role selector for demonstration. It accepts any nonempty username and password and is not authentication.
- Do not use this prototype for real hotel operations or enter guest, employee, payment, or business-sensitive data.

A production deployment for multiple staff needs authenticated accounts, a shared database, server-side role permissions, backups, and a deployment environment configured with secrets. GitHub Pages can serve static files, but does not provide those backend services.
