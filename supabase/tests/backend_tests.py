#!/usr/bin/env python3
"""
Behaviour tests for account deletion + server-side paid access.

Runs against a LOCAL / DRAFT backend only, as real signed-in users (real JWTs, so
row-level security and auth.uid() apply exactly as they do for the app).

Needs these environment variables (never printed):
  SUPABASE_URL, SUPABASE_ANON_KEY (or SUPABASE_PUBLISHABLE_KEY), SUPABASE_SERVICE_ROLE_KEY
and psql on the PATH for row counts (read-only).

The service role key is used only to create throwaway test users and fixtures and to
flip app_config values for the duration of a test; every value is restored in `finally`.

Run:  python3 supabase/tests/backend_tests.py [sql|edge|all]
"""
import json, os, secrets, subprocess, sys, urllib.error, urllib.request

URL = os.environ["SUPABASE_URL"].rstrip("/")
ANON = os.environ.get("SUPABASE_ANON_KEY") or os.environ["SUPABASE_PUBLISHABLE_KEY"]
SERVICE = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
if not any(h in URL for h in ("127.0.0.1", "localhost")):
    sys.exit("refusing to run: SUPABASE_URL is not a local backend")

RUN = secrets.token_hex(3)
results = {"sql": [0, 0], "edge": [0, 0]}
section = "sql"


def check(name, ok, detail=""):
    results[section][0 if ok else 1] += 1
    print(("PASS" if ok else "FAIL") + f" - {name}" + (f"  [{detail}]" if detail and not ok else ""))


def http(method, path, token=None, body=None, headers=None, raw=None):
    h = {"apikey": ANON}
    if token:
        h["Authorization"] = f"Bearer {token}"
    data = raw
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    h.update(headers or {})
    req = urllib.request.Request(URL + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            status, text = r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        status, text = e.code, e.read().decode()
    except (urllib.error.URLError, ConnectionError) as e:
        # e.g. the server closes the connection while an oversized body is still being sent
        status, text = 0, json.dumps({"connection_error": str(e)})
    try:
        parsed = json.loads(text) if text else None
    except ValueError:
        parsed = text
    return status, parsed


def svc(method, path, body=None, headers=None):
    h = {"apikey": SERVICE, "Prefer": "return=representation"}
    h.update(headers or {})
    return http(method, path, token=SERVICE, body=body, headers=h)


def psql(query):
    out = subprocess.run(["psql", "-X", "-At", "-c", query], capture_output=True, text=True, check=True)
    return out.stdout.strip()


def make_user(label):
    email = f"qa-account-test-{label}-{RUN}@example.test"
    password = secrets.token_urlsafe(18)
    s, u = svc("POST", "/auth/v1/admin/users", {"email": email, "password": password, "email_confirm": True})
    assert s in (200, 201), f"create user failed: {s}"
    s, tok = http("POST", "/auth/v1/token?grant_type=password", body={"email": email, "password": password})
    assert s == 200, f"sign-in failed: {s}"
    return {"id": u["id"], "email": email, "jwt": tok["access_token"]}


def drop_user(user):
    """Remove a leftover test user and everything it owns."""
    s, objs = svc("POST", "/storage/v1/object/list/recordings", {"prefix": user["id"] + "/", "limit": 1000})
    if s == 200 and objs:
        svc("DELETE", "/storage/v1/object/recordings", {"prefixes": [f"{user['id']}/{o['name']}" for o in objs]})
    svc("DELETE", f"/rest/v1/leads?email=ilike.{user['email']}")
    svc("DELETE", f"/auth/v1/admin/users/{user['id']}")


def set_sub(user, **fields):
    row = {"user_id": user["id"], "plan": "free", "status": "none", "current_period_end": None,
           "stripe_subscription_id": None, "source": "none"}
    row.update(fields)
    s, _ = svc("POST", "/rest/v1/subscriptions?on_conflict=user_id", row,
               {"Prefer": "resolution=merge-duplicates,return=representation"})
    assert s in (200, 201), f"subscription fixture failed: {s}"


def set_config(**fields):
    s, _ = svc("PATCH", "/rest/v1/app_config?id=eq.true", fields)
    assert s == 200, f"app_config update failed: {s}"


def entitlement(user):
    s, rows = http("POST", "/rest/v1/rpc/get_my_entitlement", token=user["jwt"], body={})
    assert s == 200, f"get_my_entitlement failed: {s} {rows}"
    return rows[0]


def add_recording(user, n):
    return http("POST", "/rest/v1/user_recordings", token=user["jwt"],
                body={"user_id": user["id"], "name": f"qa clip {n}", "storage_path": f"{user['id']}/qa-{n}.webm"})


def upload(user, name, content_type="audio/webm", size=64):
    return http("POST", f"/storage/v1/object/recordings/{user['id']}/{name}", token=user["jwt"],
                raw=b"\x1a" * size, headers={"Content-Type": content_type})


def counts(user):
    uid, email = user["id"], user["email"].lower()
    q = f"""select json_build_object(
      'auth_users', (select count(*) from auth.users where id = '{uid}'),
      'storage_objects', (select count(*) from storage.objects where bucket_id = 'recordings' and name like '{uid}/%'),
      'user_recordings', (select count(*) from public.user_recordings where user_id = '{uid}'),
      'user_tiers', (select count(*) from public.user_tiers where user_id = '{uid}'),
      'profiles', (select count(*) from public.profiles where user_id = '{uid}'),
      'user_entitlements', (select count(*) from public.user_entitlements where user_id = '{uid}'),
      'promo_redemptions', (select count(*) from public.promo_redemptions where user_id = '{uid}'),
      'promo_attempts', (select count(*) from public.promo_attempts where user_id = '{uid}'),
      'subscriptions', (select count(*) from public.subscriptions where user_id = '{uid}'),
      'ai_usage', (select count(*) from public.ai_usage where user_id = '{uid}'),
      'leads', (select count(*) from public.leads where lower(email) = '{email}'))"""
    return json.loads(psql(q))


# ───────────────────────────── SQL / RLS behaviour ─────────────────────────────
def sql_tests():
    global section
    section = "sql"
    a, b = make_user("a"), make_user("b")
    original = json.loads(psql("select row_to_json(c) from public.app_config c where id"))
    try:
        set_sub(a, plan="monthly", status="active", source="stripe")
        set_sub(b, plan="annual", status="active", source="stripe")

        # RLS: subscriptions
        s, rows = http("GET", "/rest/v1/subscriptions?select=user_id", token=a["jwt"])
        check("A sees exactly one subscriptions row, its own", s == 200 and [r["user_id"] for r in rows] == [a["id"]], f"{s} {rows}")
        s, rows = http("GET", f"/rest/v1/subscriptions?user_id=eq.{b['id']}&select=user_id", token=a["jwt"])
        check("A cannot select B's subscriptions row", s == 200 and rows == [], f"{s} {rows}")
        s, _ = http("GET", "/rest/v1/subscriptions?select=user_id", token=None)
        check("signed-out caller cannot read subscriptions", s in (401, 403), str(s))

        s, body = http("PATCH", f"/rest/v1/subscriptions?user_id=eq.{a['id']}", token=a["jwt"], body={"plan": "founders"})
        check("A cannot update own subscriptions row", s in (401, 403) and body.get("code") == "42501", f"{s} {body}")
        s, body = http("DELETE", f"/rest/v1/subscriptions?user_id=eq.{a['id']}", token=a["jwt"])
        check("A cannot delete own subscriptions row", s in (401, 403) and body.get("code") == "42501", f"{s} {body}")
        svc("DELETE", f"/rest/v1/subscriptions?user_id=eq.{a['id']}")
        s, body = http("POST", "/rest/v1/subscriptions", token=a["jwt"],
                       body={"user_id": a["id"], "plan": "founders", "status": "active"})
        check("A cannot insert own subscriptions row", s in (401, 403) and body.get("code") == "42501", f"{s} {body}")
        check("no subscriptions row was created by the client",
              psql(f"select count(*) from public.subscriptions where user_id = '{a['id']}'") == "0")

        # ai_usage + bump_ai_usage
        s, body = http("GET", "/rest/v1/ai_usage?select=*", token=a["jwt"])
        check("A cannot read ai_usage", s in (401, 403) and body.get("code") == "42501", f"{s} {body}")
        s, body = http("POST", "/rest/v1/rpc/bump_ai_usage", token=a["jwt"],
                       body={"p_fn": "transcribe-clip", "p_limit": 5, "p_uid": b["id"]})
        check("A cannot call bump_ai_usage for B", s in (401, 403) and body.get("code") == "42501", f"{s} {body}")
        check("B has no ai_usage row after A's attempt",
              psql(f"select count(*) from public.ai_usage where user_id = '{b['id']}'") == "0")
        s, body = http("POST", "/rest/v1/rpc/bump_ai_usage", token=a["jwt"], body={"p_fn": "transcribe-clip", "p_limit": 2})
        check("bump_ai_usage for self: 1st call allowed", s == 200 and body is True, f"{s} {body}")
        http("POST", "/rest/v1/rpc/bump_ai_usage", token=a["jwt"], body={"p_fn": "transcribe-clip", "p_limit": 2})
        s, body = http("POST", "/rest/v1/rpc/bump_ai_usage", token=a["jwt"], body={"p_fn": "transcribe-clip", "p_limit": 2})
        check("bump_ai_usage for self: call over the limit returns false", s == 200 and body is False, f"{s} {body}")
        s, body = http("POST", "/rest/v1/rpc/bump_ai_usage", token=None, body={"p_fn": "transcribe-clip", "p_limit": 2})
        check("signed-out caller cannot call bump_ai_usage", s in (401, 403), str(s))
        s, body = http("POST", "/rest/v1/rpc/delete_user_data", token=a["jwt"], body={"p_uid": b["id"]})
        check("A cannot call delete_user_data", s in (401, 403, 404), f"{s} {body}")

        # get_my_entitlement
        e = entitlement(a)
        check("no subscription: tier free, plan free, not paid",
              e["tier"] == "free" and e["plan"] == "free" and e["is_paid"] is False and e["sub_status"] == "none", str(e))
        check("old columns still present",
              all(k in e for k in ("tier", "purchased_tier", "promo_tier", "source", "promo_code", "is_founding_member",
                                   "expires_at", "promo_expired", "enforce_tiers")), str(e))
        set_sub(a, plan="founders", status="active", source="legacy_promo")
        e = entitlement(a)
        check("founders active -> tier2", e["tier"] == "tier2" and e["plan"] == "founders" and e["is_paid"] is True
              and e["source"] == "legacy_promo", str(e))
        set_sub(a, plan="monthly", status="active", source="stripe")
        e = entitlement(a)
        check("monthly active -> tier2", e["tier"] == "tier2" and e["plan"] == "monthly" and e["sub_status"] == "active"
              and e["source"] == "stripe", str(e))
        set_sub(a, plan="annual", status="trialing", source="stripe")
        check("annual trialing -> tier2", entitlement(a)["tier"] == "tier2")
        set_sub(a, plan="monthly", status="canceled", source="stripe")
        e = entitlement(a)
        check("monthly canceled -> free", e["tier"] == "free" and e["is_paid"] is False and e["sub_status"] == "canceled", str(e))
        within = psql("select to_char((now() - interval '3 days') at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')")
        outside = psql("select to_char((now() - interval '8 days') at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')")
        set_sub(a, plan="monthly", status="past_due", current_period_end=within, source="stripe")
        check("monthly past_due, 3 days after period end (inside 7 day grace) -> tier2", entitlement(a)["tier"] == "tier2")
        set_sub(a, plan="monthly", status="past_due", current_period_end=outside, source="stripe")
        check("monthly past_due, 8 days after period end (outside grace) -> free", entitlement(a)["tier"] == "free")
        set_sub(a, plan="founders", status="canceled", source="legacy_promo")
        check("founders canceled -> free", entitlement(a)["tier"] == "free")
        check("B (annual active) is tier2 and unaffected by A's changes", entitlement(b)["tier"] == "tier2")

        # free limit trigger + storage mirror. A is free here (founders canceled).
        set_config(enforce_tiers=False, free_recording_limit=3)
        codes = [add_recording(a, n)[0] for n in range(1, 5)]
        check("enforce_tiers false: free user can insert 4 recordings", codes == [201] * 4, str(codes))
        http("DELETE", f"/rest/v1/user_recordings?user_id=eq.{a['id']}", token=a["jwt"])

        set_config(enforce_tiers=True)
        e = entitlement(a)
        check("entitlement reports enforce_tiers true, limit 3, used 0",
              e["enforce_tiers"] is True and e["free_recording_limit"] == 3 and e["recordings_used"] == 0, str(e))
        codes = [add_recording(a, n)[0] for n in range(1, 4)]
        check("enforce_tiers true: free user's first 3 inserts succeed", codes == [201] * 3, str(codes))
        s, body = add_recording(a, 4)
        check("enforce_tiers true: 4th insert is blocked with free_limit_reached",
              s == 400 and "free_limit_reached" in (body or {}).get("message", ""), f"{s} {body}")
        check("still exactly 3 rows", psql(f"select count(*) from public.user_recordings where user_id = '{a['id']}'") == "3")
        check("entitlement reports recordings_used 3", entitlement(a)["recordings_used"] == 3)
        s, body = upload(a, "over-limit.webm")
        check("enforce_tiers true: free user at the limit cannot upload to storage", s in (400, 403), f"{s} {body}")
        s, body = add_recording(b, 1)
        check("enforce_tiers true: paid user B is not limited (row)", s == 201, f"{s} {body}")
        set_sub(a, plan="monthly", status="active", source="stripe")
        s, body = add_recording(a, 4)
        check("enforce_tiers true: same user once paid can insert the 4th", s == 201, f"{s} {body}")
        s, body = upload(a, "paid.webm")
        check("enforce_tiers true: paid user can upload to storage", s == 200, f"{s} {body}")
        set_config(enforce_tiers=False)
        set_sub(a, plan="monthly", status="canceled", source="stripe")
        s, body = upload(a, "launch-mode.webm")
        check("enforce_tiers false: free user over the limit can still upload (launch mode)", s == 200, f"{s} {body}")

        # bucket limits, exercised for real
        s, body = upload(a, "codec.webm", content_type="audio/webm;codecs=opus")
        check("upload with a codec parameter in the type is accepted", s == 200, f"{s} {body}")
        s, body = upload(a, "page.html", content_type="text/html")
        check("non-audio upload is rejected by the bucket", s in (400, 415, 422), f"{s} {body}")
        s, body = upload(a, "big.webm", size=20971520 + 1)
        stored = psql(f"select count(*) from storage.objects where bucket_id = 'recordings' and name = '{a['id']}/big.webm'")
        check("upload over 20 MB is rejected (HTTP 400/413 or connection closed) and nothing is stored",
              s in (0, 400, 413) and stored == "0", f"{s} {body} stored={stored}")
        s, body = upload(a, "almost.webm", size=1024 * 1024)
        check("a 1 MB audio upload is accepted", s == 200, f"{s} {body}")
        s, body = http("POST", f"/storage/v1/object/recordings/{b['id']}/intruder.webm", token=a["jwt"],
                       raw=b"\x1a" * 8, headers={"Content-Type": "audio/webm"})
        check("A cannot upload into B's folder", s in (400, 403), f"{s} {body}")
    finally:
        set_config(enforce_tiers=original["enforce_tiers"], free_recording_limit=original["free_recording_limit"])
        drop_user(a)
        drop_user(b)
    check("app_config restored (enforce_tiers false, limit 3)",
          psql("select enforce_tiers::text || ',' || free_recording_limit from public.app_config where id") == "false,3")


# ───────────────────────────── Edge functions ─────────────────────────────
def fn(name, token=None, body=None, method="POST"):
    return http(method, f"/functions/v1/{name}", token=token, body=body)


def edge_tests():
    global section
    section = "edge"
    for name in ("transcribe-clip", "personalize-prompts", "build-track", "verify-tier", "delete-account"):
        s, body = fn(name, body={})
        check(f"{name}: 401 with no JWT", s == 401, f"{s} {body}")
        s, body = fn(name, token=ANON, body={})
        check(f"{name}: 401 with the anon key instead of a user JWT", s == 401, f"{s} {body}")
    for method in ("POST", "GET"):
        s, body = fn("stripe-webhook", body={"type": "invoice.paid"} if method == "POST" else None, method=method)
        check(f"stripe-webhook {method}: 501 not_configured", s == 501 and body == {"error": "not_configured"}, f"{s} {body}")

    a, b, c = make_user("a"), make_user("b"), make_user("c")
    original = json.loads(psql("select row_to_json(c) from public.app_config c where id"))
    try:
        s, body = fn("verify-tier", token=a["jwt"], body={})
        check("verify-tier: 200 with a valid JWT", s == 200 and body.get("tier") == "free", f"{s} {body}")

        # Daily caps lowered to 1. Empty body: fails validation AFTER the cap check, so no AI call is ever made.
        set_config(ai_cap_transcribe=1, ai_cap_personalize=1, ai_cap_build_track=1)
        for name in ("transcribe-clip", "personalize-prompts", "build-track"):
            s1, b1 = fn(name, token=a["jwt"], body={})
            s2, b2 = fn(name, token=a["jwt"], body={})
            check(f"{name}: 1st call passes the cap and fails body validation (400, no AI call)", s1 == 400, f"{s1} {b1}")
            check(f"{name}: 2nd call is 429 daily_limit", s2 == 429 and b2 == {"error": "daily_limit"}, f"{s2} {b2}")
        check("caps are enforced with enforce_tiers false", original["enforce_tiers"] is False)
        s, body = fn("transcribe-clip", token=b["jwt"], body={})
        check("caps are per user: B's 1st call is not limited by A", s == 400, f"{s} {body}")
        check("ai_usage has one row per capped function for A, count 1",
              psql(f"select count(*) || ':' || coalesce(max(count), 0) from public.ai_usage where user_id = '{a['id']}'") == "3:1")
        set_config(ai_cap_transcribe=original["ai_cap_transcribe"], ai_cap_personalize=original["ai_cap_personalize"],
                   ai_cap_build_track=original["ai_cap_build_track"])

        # delete-account fixtures for A and B
        code = psql("select code from public.promo_codes order by code limit 1")
        for u in (a, b):
            for n in (1, 2):
                assert upload(u, f"clip-{n}.webm")[0] == 200
                assert add_recording(u, n)[0] == 201
            mixed = u["email"].replace("qa-account", "QA-Account")
            assert svc("POST", "/rest/v1/leads", {"name": "QA", "email": mixed})[0] == 201
            assert svc("POST", "/rest/v1/user_entitlements", {"user_id": u["id"], "tier": "tier1", "source": "admin"})[0] == 201
            assert svc("POST", "/rest/v1/promo_redemptions", {"user_id": u["id"], "code": code})[0] == 201
            assert svc("POST", "/rest/v1/promo_attempts", {"user_id": u["id"]})[0] == 201
            set_sub(u, plan="monthly", status="canceled", source="stripe")
            if u is b:
                assert http("POST", "/rest/v1/rpc/bump_ai_usage", token=u["jwt"], body={"p_fn": "build-track", "p_limit": 5})[0] == 200

        # 409: a paying user is never deleted
        set_sub(c, plan="monthly", status="active", stripe_subscription_id=f"sub_qa_{RUN}", source="stripe")
        s, body = fn("delete-account", token=c["jwt"], body={})
        check("delete-account: 409 active_subscription for a user with a live Stripe subscription",
              s == 409 and body == {"error": "active_subscription"}, f"{s} {body}")
        check("that user still exists", psql(f"select count(*) from auth.users where id = '{c['id']}'") == "1")

        before_a, before_b = counts(a), counts(b)
        print("  counts before  A:", json.dumps(before_a))
        print("  counts before  B:", json.dumps(before_b))
        check("fixtures in place for A and B", all(v >= 1 for v in before_a.values()) and all(v >= 1 for v in before_b.values()))

        s, body = fn("delete-account", token=a["jwt"], body={"user_id": b["id"]})
        check("delete-account with A's JWT returns {ok:true}", s == 200 and body == {"ok": True}, f"{s} {body}")
        after_a, after_b = counts(a), counts(b)
        print("  counts after   A:", json.dumps(after_a))
        print("  counts after   B:", json.dumps(after_b))
        check("all of A's rows, storage objects and auth user are gone", all(v == 0 for v in after_a.values()), str(after_a))
        check("B's data is untouched (a user_id in the body is ignored)", after_b == before_b, f"{before_b} -> {after_b}")
        s, body = fn("verify-tier", token=a["jwt"], body={})
        check("A's old JWT no longer works", s == 401, f"{s} {body}")
        s, body = fn("verify-tier", token=b["jwt"], body={})
        check("B can still use the app", s == 200, f"{s} {body}")
    finally:
        set_config(ai_cap_transcribe=original["ai_cap_transcribe"], ai_cap_personalize=original["ai_cap_personalize"],
                   ai_cap_build_track=original["ai_cap_build_track"])
        svc("DELETE", f"/rest/v1/subscriptions?user_id=eq.{c['id']}")
        for u in (a, b, c):
            drop_user(u)
    check("app_config caps restored (200 / 20 / 30)",
          psql("select ai_cap_transcribe || ',' || ai_cap_personalize || ',' || ai_cap_build_track from public.app_config where id") == "200,20,30")
    check("no test users left behind",
          psql(f"select count(*) from auth.users where email like 'qa-account-test-%-{RUN}@example.test'") == "0")


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    if which in ("sql", "all"):
        print("== SQL / RLS behaviour (as real signed-in users) ==")
        sql_tests()
    if which in ("edge", "all"):
        print("== Edge functions ==")
        edge_tests()
    failed = 0
    for name, (p, f) in results.items():
        if p or f:
            print(f"SUMMARY {name}: {p} passed, {f} failed")
            failed += f
    sys.exit(1 if failed else 0)
