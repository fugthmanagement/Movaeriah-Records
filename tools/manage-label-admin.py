#!/usr/bin/env python3
"""Verify or grant Movaeriah's first label admin from an authorized Google Cloud Shell.

No API key, service-account file, or Firebase login password is used. The default
command is read-only. Explicit --apply with the exact verified UID enables one write.
"""
import argparse
import json
import subprocess
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

PROJECT = "movaeriah-records"
MANAGEMENT_EMAIL = "fugthmanagement@gmail.com"
IDENTITY = f"https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}"
IAM = f"https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}:testIamPermissions"


def gcloud(*args):
    try:
        return subprocess.check_output(
            ["gcloud", *args], text=True, stderr=subprocess.DEVNULL, timeout=45
        ).strip()
    except (OSError, subprocess.SubprocessError):
        raise ValueError("Google Cloud CLI session unavailable. Open and authorize Cloud Shell.") from None


def api(op, url, data, token):
    req = Request(url, data=json.dumps(data).encode(), method="POST", headers={
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
        "x-goog-user-project": PROJECT,
    })
    try:
        with urlopen(req, timeout=30) as response:
            return json.load(response)
    except HTTPError as err:
        raise ValueError(f"{op} failed (HTTP {err.code}). Verify project IAM permissions and API access.") from None
    except (URLError, TimeoutError):
        raise ValueError(f"{op} could not reach Google Cloud.") from None


def matched_account(response, email, uid=None):
    users = response.get("users", [])
    if len(users) != 1:
        raise ValueError("Expected exactly one Firebase account for the management email. Nothing was written.")
    user = users[0]
    actual_email = user.get("email", "").strip().lower()
    actual_uid = user.get("localId", "")
    if not actual_uid or actual_email != email or user.get("disabled") or (uid and uid != actual_uid):
        raise ValueError("The exact management account and UID did not match. Nothing was written.")
    claims = json.loads(user.get("customAttributes") or "{}")
    if not isinstance(claims, dict):
        raise ValueError("Existing custom claims are invalid. Nothing was written.")
    return actual_uid, claims


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--uid", help="Exact Auth UID, independently verified under Firebase Authentication → Users")
    parser.add_argument("--apply", action="store_true", help="Add only admin:true to the verified account")
    opts = parser.parse_args()
    if opts.apply and not opts.uid:
        parser.error("--apply requires the exact verified Firebase Auth --uid")
    active = gcloud("auth", "list", "--filter=status:ACTIVE", "--format=value(account)")
    if active.strip().lower() != MANAGEMENT_EMAIL:
        raise ValueError("The active Google Cloud account is not the verified label management identity.")
    project = json.loads(gcloud("projects", "describe", PROJECT, "--format=json"))
    if project.get("projectId") != PROJECT or project.get("lifecycleState") != "ACTIVE":
        raise ValueError("Could not verify the active Movaeriah Records project.")
    token = gcloud("auth", "print-access-token", f"--account={MANAGEMENT_EMAIL}")
    if not token:
        raise ValueError("No Google Cloud credentials were returned.")
    required = {"firebaseauth.users.get"}
    if opts.apply:
        required.add("firebaseauth.users.update")
    permissions = api("Checking project permissions", IAM, {"permissions": sorted(required)}, token)
    if not required.issubset(permissions.get("permissions", [])):
        raise ValueError("The active Google identity lacks required Firebase Authentication permissions.")
    def lookup():
        result = api("Verifying management Auth account", IDENTITY + "/accounts:lookup",
                     {"email": [MANAGEMENT_EMAIL]}, token)
        return matched_account(result, MANAGEMENT_EMAIL, opts.uid)
    uid, claims = lookup()
    print(f"Verified project: {PROJECT}")
    print(f"Verified management Auth UID: {uid}")
    print(f"Current Firebase admin claim: {'enabled' if claims.get('admin') is True else 'not assigned'}")
    if not opts.apply or claims.get("admin") is True:
        print("No changes made.")
        return
    _, rechecked = lookup()
    if claims != rechecked:
        raise ValueError("Claims changed during verification. Rerun the read-only check.")
    next_claims = {**claims, "admin": True}
    api("Granting label admin", IDENTITY + "/accounts:update",
        {"localId": uid, "customAttributes": json.dumps(next_claims)}, token)
    try:
        updated_uid, after = lookup()
        if updated_uid != uid or after != next_claims:
            raise ValueError("Readback did not match.")
    except ValueError:
        raise ValueError("The update request returned, but readback could not verify it. Run the read-only check; do not assume it succeeded.") from None
    print("Verified: label admin enabled; other claims preserved. Click Refresh account access in the Production Desk.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, TypeError, KeyError) as err:
        print(f"Stopped: {err}", file=sys.stderr)
        sys.exit(1)
