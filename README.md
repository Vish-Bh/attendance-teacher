# Attendance Teacher Dashboard

## Run locally

Configure the required API values in `attendance-api/.env` from `.env.example`, including the JWT/binding secrets, bootstrap admin credentials, persistent `DB_PATH`, `TRUSTED_CLIENT_CIDRS`, `PUBLIC_SERVER_URL`, and `CORS_ORIGINS`. Start the API with `npm start` from `attendance-api`. For checkpoint requests, each classroom's client subnet is configured on its room record in the admin console.

```powershell
cd attendance-teacher
npm run dev
```

Open `http://localhost:5173` for the teacher workspace. Sign in with an administrator-issued teacher account; the dashboard only shows classes assigned to that teacher. Teachers can start a 15-minute-or-longer lecture, monitor the START/END roster, finalize it, export attendance, and submit audited overrides with a mandatory reason. The API address defaults to `http://localhost:3000`; it can be changed at sign-in or in the dashboard header. To use the dashboard from another device on the LAN, serve the dashboard and API on reachable addresses and use the API host's LAN IP.

Open `http://localhost:5173/admin` for the administrator console. Sign in with an account created through `POST /api/auth/login` or the bootstrap administrator credentials. The console manages teachers, rooms, classes, students, device approval/revocation, and audit logs.

Use the **Edit** action on teachers, rooms, classes, and students to update their details and active status. Room subnet values are validated as IPv4 CIDRs; beacon secrets can be replaced or cleared without displaying the existing secret.

Attendance records refresh every four seconds during an active session. Final decisions are `PRESENT`, `START_ONLY`, `END_ONLY`, `ABSENT`, or `TECHNICAL_FAILURE`.

## Enforcing the class network

The teacher-selected network profile is mapped to client IPv4 subnets on the server. Set `NETWORK_PROFILE_CIDRS` before starting the API, using the actual subnet assigned by each classroom router. For example:

```powershell
$env:NETWORK_PROFILE_CIDRS = "Room101=192.168.10.0/24;Room102=192.168.20.0/24"
node server.js
```

Replace those example ranges with the router's real client subnets. Multiple non-overlapping ranges for one profile can be separated with `|`. The API checks the socket's source IP, not a client-reported Wi-Fi name or `X-Forwarded-For`.

To find a subnet, check the router's DHCP/LAN settings. For a simple `/24` network, a server address such as `192.168.10.5` with subnet mask `255.255.255.0` corresponds to `192.168.10.0/24`.

The phone and API server must be able to reach each other on the local network; internet access is not required. If the API server is central and classroom routers use separate networks, those networks must be routed to the server and use distinct, non-overlapping subnets. Student check-ins also require an approved device, a one-time nonce, a valid Android hardware-attested signature, the correct checkpoint window, and (when provisioned) the room's rotating BLE beacon token.

## CORS

Browser origins are denied unless explicitly listed. Set `CORS_ORIGINS` to the exact comma-separated dashboard origins, for example `http://localhost:5173,http://localhost:5174`. CORS controls browser access, not network access; the trusted-client subnet check above is enforced by the API for every request.
