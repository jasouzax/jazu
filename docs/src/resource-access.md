# Accounts and resource ownership

JAZU accounts are independent of Google sign-in. An address such as `eva@jasouza.com` or `john@ppl.jasouza.com` is a login name, not a mailbox or a claim that email forwarding exists. Account addresses are unique and never recycled. An immutable `jazu:` subject identifies each account internally. A Google account with the same email does not inherit the JAZU account's grants.

## Set up a node

`node src/main.ts node users windows-pc` lists local owners and rights. Use `--add-owner ACCOUNT`, `--remove-owner ACCOUNT`, `--set-member ACCOUNT:rw` or `--remove-member ACCOUNT` to edit individual grants; add `--project ID` for a project. These commands edit local policy only. Deploy explicitly with `cloud force`; the live website list and membership editor are under **Account → Resource access**. See [node management](action/node.md#website-computes-access) for legacy-policy conversion and partial file roots.

Use the existing Google subject as a bootstrap resource owner, invite the new account, and then transfer ownership. These commands edit local configuration; cloud deployment remains explicit.

```powershell
node src/main.ts node access windows-pc --owners GOOGLE_SUBJECT --passkeys 1
node src/main.ts cloud force
node src/main.ts node restart windows-pc
```

In the website account menu, verify your passkey, open **Resource access**, and choose **Invite JAZU account**. Give the recipient the private enrollment link. It expires after 24 hours and works once. The recipient chooses a password of at least 15 characters and subsequently uses **Sign in with JAZU**. They can add and verify passkeys in the existing account menu.

After enrollment, a resource owner can transfer ownership in that resource's form. Local administration can also replace the deployed seed policy:

```powershell
node src/main.ts node access windows-pc --owners eva@jasouza.com --members john@ppl.jasouza.com:r --member-root "D:/shared" --passkeys 1
node src/main.ts cloud force
node src/main.ts node restart windows-pc
```

`owners` and `members` activate explicit membership. They replace the legacy implicit website-owner and `users` grants, even if `owner: true` or old `users` remain in the file. Resource owners have all data rights and membership management. Members receive independent rights, written in `rwx` order:

| Grant | Permission |
|---|---|
| `r` | Read, list, stat and download files |
| `w` | Write, create, rename and remove files |
| `x` | Run locally approved project actions |
| `rw`, `rx`, `wx`, `rwx` | Combine the corresponding rights |
| Empty string | No data rights |

Partial node file grants require an existing, explicit `member_root` directory, set with `--member-root`. Create it on the node before sharing it. These members see that shared directory rather than the whole machine. Keep service credentials, runtime configuration and executable code outside it. The website membership form cannot widen this operator-selected boundary.

Copy requires both read and write. Full native terminals, automation scripts, browser control and private node metadata require **all three node rights**. Project rights never grant a full node terminal. Write without read supports direct paths but cannot browse directories. A node's execute right alone does not expose arbitrary command execution.

`--members` accepts comma-separated `account:rights` pairs, a JSON object, or `none`. `--owners none --members none` keeps a node inaccessible through authenticated website accounts; local machine operation is unaffected. Guest access remains an independent, explicitly configured, read-only grant under `guest_root`. Disable it as well when keeping a machine private.

Nodes default to two registered passkeys and a verified browser session. Set `--passkeys 0`, `1` or `2`; zero still requires account login. A synced credential counts once. Website administration continues to require the website owner's separate authority and two-passkey rule.

## Share a project without sharing its host

Project IDs are unique across the node catalog. Configure an absolute native directory, resource owners and members:

```powershell
node src/main.ts node access windows-pc --project calculator --share-root "D:/projects/calculator" --owners eva@jasouza.com --members john@ppl.jasouza.com:rw --passkeys 1
node src/main.ts cloud force
node src/main.ts node restart windows-pc
```

The project appears as `calculator (windows-pc)` in Computes. Its virtual `/` is the shared directory. File requests are confined again on the native node, including rename/copy destinations and symlinks. Project membership does not require node membership, and neither the project root nor other members' identities are returned to ordinary members.

The node descriptor can define approved actions in `access.projects`:

```json
"access": {
  "owners": ["eva@jasouza.com"],
  "members": {},
  "passkeys": 1,
  "projects": {
    "calculator": {
      "root": "D:/projects/calculator",
      "owners": ["eva@jasouza.com"],
      "members": { "john@ppl.jasouza.com": "rwx" },
      "passkeys": 1,
      "actions": {
        "test": {
          "command": "C:/Program Files/nodejs/node.exe",
          "args": ["--test", "tests/calculator.test.js"]
        }
      }
    }
  }
}
```

Execute-enabled members choose an action in **Resource access**. The operator supplies the executable and fixed arguments; the browser supplies only an action name. Actions run without a command shell, with a 30-second timeout, bounded output, one concurrent action per project and four per node. Provider credentials are omitted from the child environment. Prefer absolute executable paths. Actions and files still use the node service's OS identity: this is application authorization, not an OS sandbox. Approve only commands appropriate for the project's writable content.

Full native node control belongs to trusted deployment operators. Nodes in one deployment share transport credentials; an OS administrator or someone who can read those credentials retains infrastructure authority beyond these website ACLs. Keep deployment credentials and executable or automatically watched code outside partial file shares, and use approved actions with care when their inputs are writable by members.

An Editor role on the project node enables live Overview research editing: `r` permits reading and `w` permits editing. JAZU accounts use explicit project shares; they do not inherit the older Google-email `collaborators` grants. Website site-map administration remains separate. Published static pages and already-public external source repositories remain public; a resource share does not retroactively unpublish them.

## Git access

For a shared project already configured as a repository on its node, choose **Create project Git token**. Use the displayed account as the Git username and its token as the password. Tokens expire after 30 days or any membership revision, and require the resource's passkey threshold when issued. Each account can hold twenty current tokens per project; expired and superseded tokens are pruned during issuance. Every Git operation checks the current policy, account state and registered passkey count. Passwords and tokens never belong in clone URLs or public configuration.

```powershell
git clone https://repo.jasouza.com/calculator
```

Read and write are checked independently. Non-owner writers can push review branches; deployment branches and tags retain the resource-owner restriction. Direct legacy repository tokens cannot bypass a catalog-managed project's policy. Managed projects are excluded from anonymous repository mirrors and legacy OCI grants; project-scoped OCI/package access is not exposed by this interface. Existing public source URLs are still public.

Private `server.json` project entries can also declare `access: { "owners": [...], "members": {...} }` for local token-based Git. That policy intersects the token's existing role and removes the global token owner's implicit membership bypass.

## Administration and recovery

Only a resource's current owners can change its owners or members through the website. The form uses a policy revision; concurrent edits return a conflict instead of overwriting one another. Changes close existing node sockets, and project HTTP requests consult current membership on every operation. Project compute metadata refreshes on focus, account changes and every 30 seconds while visible.

The website administrator cannot reset or reassign an existing JAZU account, nor enroll an unclaimed account already named by a resource they do not manage. Create accounts before granting them exclusive resource ownership, or bootstrap with an existing verified subject. Password changes require the current password and recent authentication; changing a password revokes other sessions. Account deletion disables the identity permanently while retaining its reserved address.

Local configuration is the recovery authority. Each `node access` edit stamps a new `revision` for that node or project. Deploying it replaces any live membership override for that resource, including when the configured owners happen to be unchanged. Editing JSON manually requires changing that resource's `revision` to a fresh value when intentionally resetting a live override. A selected-node enrollment preserves the other nodes' deployed policies.

Enrollment links are deliberately handed to recipients rather than sent automatically. Expired pending invitations and lost passwords require the trusted infrastructure operator to recover the account in D1; website administrators have no account-reset endpoint. Do not delete a reserved `auth_accounts` row or reuse its address.

## Implementation

`shared/resource_access.ts` defines rights and principals; `shared/node_access.ts` validates node/project policy. `cloud/api/resource_policy.ts` combines authored policies with versioned D1 membership overrides. `cloud/api/resources.ts` serves scoped files/actions, membership edits and Git tokens. `cloud/api/auth/accounts.ts` owns enrollment and password login. `0014_resource_accounts.sql` adds identities, invites, login limits, membership overrides and scoped token hashes.

Passwords use the platform's standard scrypt implementation with the 16 MiB cost profile (`N=16384`, `r=8`, `p=5`) documented by [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Worker bundles retain `node:crypto` as an external module; the configured compatibility date enables [Cloudflare's Node crypto support](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/). Password validation is covered both under Node and the actual Worker runtime.

`src/server/resources.ts` runs the signed native transport. `cloud/hub/hub.ts` checks node rights and injects filesystem scopes; the native agent checks the scope again. Agents advertise file-scope capability version 2; older agents cannot serve authenticated partial grants. Guest-only version 1 scopes remain compatible.

The account menu and project Computes are in `desk/work/accounts.ts` and `desk/server/resources.ts`. Website and node software must both be updated; deployment applies the new D1 migration before exposing the routes.
