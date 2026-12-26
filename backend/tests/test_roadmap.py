"""
Tests for the community-driven roadmap endpoints:
  GET /roadmap
  POST /roadmap/items
  POST /roadmap/items/{item_id}/vote
  PATCH /roadmap/items/{item_id}
  DELETE /roadmap/items/{item_id}
"""
import pytest
from sqlalchemy.orm import Session

from core.security import create_access_token, get_password_hash
from api.v1 import roadmap as roadmap_api
from models.club import Club
from models.comment import Comment
from models.roadmap import RoadmapItem, RoadmapVote
from models.user import User, UserRole


def _headers(u: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    roadmap_api._create_limiter.reset()
    yield
    db.rollback()
    db.query(Comment).filter(Comment.parent_type == "roadmap").delete(synchronize_session=False)
    item_ids = [i.id for i in db.query(RoadmapItem).filter(
        (RoadmapItem.club_id == club.id) | (RoadmapItem.club_id.is_(None))
    ).all()]
    if item_ids:
        db.query(RoadmapVote).filter(RoadmapVote.item_id.in_(item_ids)).delete(synchronize_session=False)
        db.query(RoadmapItem).filter(RoadmapItem.id.in_(item_ids)).delete(synchronize_session=False)
    db.query(User).filter(User.email == "pm@test.de").delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def admin(db: Session, club: Club):
    u = User(
        email="roadmap_admin@test.de",
        name="Roadmap Admin",
        hashed_password=get_password_hash("x"),
        role=UserRole.admin,
        club_id=club.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    yield u
    db.rollback()
    db.query(User).filter(User.id == u.id).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def superadmin(db: Session):
    u = User(
        email="roadmap_super@test.de",
        name="Roadmap Superadmin",
        hashed_password=get_password_hash("x"),
        role=UserRole.superadmin,
        club_id=None,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    yield u
    db.rollback()
    db.query(User).filter(User.id == u.id).delete(synchronize_session=False)
    db.commit()


def test_list_roadmap_unauthenticated(client):
    r = client.get("/api/v1/roadmap")
    assert r.status_code == 401


def test_list_roadmap_empty_or_official(client, user, auth_headers, db):
    official = RoadmapItem(
        title="Desktop-Master-Detail",
        description="Fresh look and feel",
        status="planned",
        is_official=True,
        is_pinned=True,
        tags="desktop, ui",
    )
    db.add(official)
    db.commit()

    r = client.get("/api/v1/roadmap", headers=auth_headers)
    assert r.status_code == 200
    data = r.json()
    assert isinstance(data, list)
    titles = [x["title"] for x in data]
    assert "Desktop-Master-Detail" in titles
    official_entry = next(x for x in data if x["title"] == "Desktop-Master-Detail")
    assert official_entry["is_official"] is True
    assert official_entry["is_pinned"] is True
    assert "desktop" in official_entry["tags"]
    assert official_entry["vote_count"] == 0
    assert official_entry["has_voted"] is False


def test_create_roadmap_item(client, user, auth_headers, db):
    payload = {
        "title": "Königs-Tippspiel für Abende",
        "description": "Tippen vor dem Spiel",
        "category": "evening",
        "tags": "tippspiel, king",
    }
    r = client.post("/api/v1/roadmap/items", json=payload, headers=auth_headers)
    assert r.status_code == 201
    created = r.json()
    assert created["title"] == "Königs-Tippspiel für Abende"
    assert created["description"] == "Tippen vor dem Spiel"
    assert created["category"] == "evening"
    assert "tippspiel" in created["tags"]
    assert created["status"] == "idea"
    assert created["vote_count"] == 1
    assert created["has_voted"] is True
    assert created["is_official"] is False
    assert created["club_id"] == user.club_id


def test_create_roadmap_item_validation(client, auth_headers):
    r = client.post("/api/v1/roadmap/items", json={"title": " "}, headers=auth_headers)
    assert r.status_code == 400

    r = client.post("/api/v1/roadmap/items", json={"title": "A" * 201}, headers=auth_headers)
    assert r.status_code == 400


def test_toggle_vote(client, user, second_user, auth_headers, db):
    item = RoadmapItem(
        title="Bierkrug-Zähler",
        status="idea",
        club_id=user.club_id,
        created_by_user_id=user.id,
    )
    db.add(item)
    db.commit()

    r = client.post(f"/api/v1/roadmap/items/{item.id}/vote", headers=auth_headers)
    assert r.status_code == 200
    res = r.json()
    assert res["has_voted"] is True
    assert res["vote_count"] == 1

    h2 = _headers(second_user)
    r2 = client.post(f"/api/v1/roadmap/items/{item.id}/vote", headers=h2)
    assert r2.status_code == 200
    res2 = r2.json()
    assert res2["has_voted"] is True
    assert res2["vote_count"] == 2

    r3 = client.post(f"/api/v1/roadmap/items/{item.id}/vote", headers=auth_headers)
    assert r3.status_code == 200
    res3 = r3.json()
    assert res3["has_voted"] is False
    assert res3["vote_count"] == 1

    r_bad = client.post("/api/v1/roadmap/items/99999/vote", headers=auth_headers)
    assert r_bad.status_code == 404


def test_admin_move_tag_pin_duplicate(client, admin, user, auth_headers, db):
    admin_hdr = _headers(admin)
    target_item = RoadmapItem(
        title="Kassenbuch Export",
        status="planned",
        club_id=user.club_id,
        created_by_user_id=user.id,
    )
    dup_item = RoadmapItem(
        title="CSV Export Kasse",
        status="idea",
        club_id=user.club_id,
        created_by_user_id=user.id,
    )
    db.add_all([target_item, dup_item])
    db.commit()

    # Admin pins/marks target item
    r_pin = client.patch(
        f"/api/v1/roadmap/items/{target_item.id}",
        json={"is_pinned": True, "category": "kasse", "tags": "export, csv, excel"},
        headers=admin_hdr,
    )
    assert r_pin.status_code == 200
    data_pin = r_pin.json()
    assert data_pin["is_pinned"] is True
    assert data_pin["category"] == "kasse"
    assert "export" in data_pin["tags"]

    # Admin marks dup_item as duplicate of target_item
    r_dup = client.patch(
        f"/api/v1/roadmap/items/{dup_item.id}",
        json={"duplicate_of_id": target_item.id, "admin_notes": "Bereits in Planung"},
        headers=admin_hdr,
    )
    assert r_dup.status_code == 200
    data_dup = r_dup.json()
    assert data_dup["status"] == "duplicate"
    assert data_dup["duplicate_of_id"] == target_item.id
    assert data_dup["duplicate_of_title"] == "Kassenbuch Export"
    assert data_dup["admin_notes"] == "Bereits in Planung"

    # Self duplicate fails
    r_self = client.patch(
        f"/api/v1/roadmap/items/{target_item.id}",
        json={"duplicate_of_id": target_item.id},
        headers=admin_hdr,
    )
    assert r_self.status_code == 400


def test_update_roadmap_item_by_creator(client, user, auth_headers, db):
    item = RoadmapItem(
        title="My Feature",
        description="Original text",
        status="idea",
        club_id=user.club_id,
        created_by_user_id=user.id,
    )
    db.add(item)
    db.commit()

    r = client.patch(
        f"/api/v1/roadmap/items/{item.id}",
        json={"title": "My Updated Feature", "description": "New description"},
        headers=auth_headers,
    )
    assert r.status_code == 200
    data = r.json()
    assert data["title"] == "My Updated Feature"
    assert data["description"] == "New description"


def test_delete_roadmap_item(client, user, second_user, admin, superadmin, db):
    h_user = _headers(user)
    h_user2 = _headers(second_user)
    h_admin = _headers(admin)
    h_super = _headers(superadmin)

    item = RoadmapItem(
        title="Delete Me",
        status="idea",
        club_id=user.club_id,
        created_by_user_id=user.id,
    )
    db.add(item)
    db.commit()

    r_no = client.delete(f"/api/v1/roadmap/items/{item.id}", headers=h_user2)
    assert r_no.status_code == 403

    r_del = client.delete(f"/api/v1/roadmap/items/{item.id}", headers=h_user)
    assert r_del.status_code == 200
    assert db.query(RoadmapItem).filter(RoadmapItem.id == item.id).first() is None

    official = RoadmapItem(
        title="Official Item",
        status="planned",
        is_official=True,
    )
    db.add(official)
    db.commit()

    r_admin_no = client.delete(f"/api/v1/roadmap/items/{official.id}", headers=h_admin)
    assert r_admin_no.status_code == 403

    r_super_del = client.delete(f"/api/v1/roadmap/items/{official.id}", headers=h_super)
    assert r_super_del.status_code == 200
    assert db.query(RoadmapItem).filter(RoadmapItem.id == official.id).first() is None


def test_superadmin_global_roadmap_permissions(client, user, db):
    pm = User(
        email="pm@test.de",
        name="Platform Superadmin",
        hashed_password=get_password_hash("pass"),
        role=UserRole.superadmin,
        club_id=None,  # Superadmin has cross-club rights
        is_active=True,
    )
    db.add(pm)
    db.commit()
    pm_headers = _headers(pm)

    # PM creates official/global item
    item = RoadmapItem(
        title="Live Scoring Overlay",
        status="idea",
        is_official=True,
    )
    db.add(item)
    db.commit()

    # PM moves status, pins, and adds admin notes
    r_patch = client.patch(
        f"/api/v1/roadmap/items/{item.id}",
        json={
            "status": "planned",
            "is_pinned": True,
            "category": "evening",
            "tags": "overlay, obs, stream",
            "admin_notes": "Geplant für Q3",
        },
        headers=pm_headers,
    )
    assert r_patch.status_code == 200
    data = r_patch.json()
    assert data["status"] == "planned"
    assert data["is_pinned"] is True
    assert data["category"] == "evening"
    assert "overlay" in data["tags"]
    assert data["admin_notes"] == "Geplant für Q3"

    # PM can delete official item
    r_del = client.delete(f"/api/v1/roadmap/items/{item.id}", headers=pm_headers)
    assert r_del.status_code == 200
    assert db.query(RoadmapItem).filter(RoadmapItem.id == item.id).first() is None


def test_roadmap_comments_integration(client, user, second_user, auth_headers, db):
    item = RoadmapItem(
        title="Bierrunden-Rechner",
        status="idea",
        club_id=user.club_id,
        created_by_user_id=user.id,
    )
    db.add(item)
    db.commit()

    # Post comment on roadmap item
    r_comment = client.post(
        f"/api/v1/comments/roadmap/{item.id}",
        json={"text": "Super Idee, bitte auch für Schnaps!"},
        headers=auth_headers,
    )
    assert r_comment.status_code == 200
    c_data = r_comment.json()
    assert c_data["text"] == "Super Idee, bitte auch für Schnaps!"

    # List comments on roadmap item
    r_list = client.get(f"/api/v1/comments/roadmap/{item.id}", headers=auth_headers)
    assert r_list.status_code == 200
    list_data = r_list.json()
    assert len(list_data) == 1
    assert list_data[0]["id"] == c_data["id"]

    # Toggle reaction on comment
    r_react = client.post(
        f"/api/v1/comments/{c_data['id']}/reactions",
        json={"emoji": "👍"},
        headers=_headers(second_user),
    )
    assert r_react.status_code == 200

    # Roadmap item list returns comment_count == 1
    r_road = client.get("/api/v1/roadmap", headers=auth_headers)
    assert r_road.status_code == 200
    items = r_road.json()
    target = next(it for it in items if it["id"] == item.id)
    assert target["comment_count"] == 1


# ---------------------------------------------------------------------------
# Hardening: permissions, validation, votes, duplicates, deletion, notifications
# ---------------------------------------------------------------------------

@pytest.fixture()
def other_club_admin(db: Session):
    c = Club(name="Other Club", slug="other-club-roadmap")
    db.add(c)
    db.commit()
    db.refresh(c)
    u = User(
        email="other_admin@test.de", name="Other Admin", hashed_password=get_password_hash("x"),
        role=UserRole.admin, club_id=c.id, is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    yield u
    db.rollback()
    ids = [i.id for i in db.query(RoadmapItem).filter(RoadmapItem.club_id == c.id).all()]
    if ids:
        db.query(RoadmapVote).filter(RoadmapVote.item_id.in_(ids)).delete(synchronize_session=False)
        db.query(RoadmapItem).filter(RoadmapItem.id.in_(ids)).delete(synchronize_session=False)
    db.query(User).filter(User.id == u.id).delete(synchronize_session=False)
    db.delete(c)
    db.commit()


def _item(db, **kw) -> RoadmapItem:
    it = RoadmapItem(title=kw.pop("title", "Idee"), status=kw.pop("status", "idea"), **kw)
    db.add(it)
    db.commit()
    db.refresh(it)
    return it


def test_club_admin_cannot_manage_official_item(client, admin, db):
    official = _item(db, is_official=True, status="planned")
    r = client.patch(f"/api/v1/roadmap/items/{official.id}", json={"status": "completed"}, headers=_headers(admin))
    assert r.status_code == 403
    r = client.patch(f"/api/v1/roadmap/items/{official.id}", json={"is_pinned": True}, headers=_headers(admin))
    assert r.status_code == 403


def test_club_admin_cannot_touch_other_club_item(client, admin, other_club_admin, db):
    foreign = _item(db, club_id=other_club_admin.club_id, created_by_user_id=other_club_admin.id)
    assert client.patch(f"/api/v1/roadmap/items/{foreign.id}", json={"status": "planned"}, headers=_headers(admin)).status_code == 403
    assert client.delete(f"/api/v1/roadmap/items/{foreign.id}", headers=_headers(admin)).status_code == 403
    # Voting is global: members of any club can back an idea.
    assert client.post(f"/api/v1/roadmap/items/{foreign.id}/vote", headers=_headers(admin)).status_code == 200


def test_list_shows_other_club_items(client, user, auth_headers, other_club_admin, db):
    _item(db, title="Fremd", club_id=other_club_admin.club_id)
    titles = [x["title"] for x in client.get("/api/v1/roadmap", headers=auth_headers).json()]
    assert "Fremd" in titles


def test_duplicate_target_may_be_in_other_club(client, admin, other_club_admin, db):
    mine = _item(db, club_id=admin.club_id, created_by_user_id=admin.id)
    foreign = _item(db, title="Geheim", club_id=other_club_admin.club_id)
    r = client.patch(f"/api/v1/roadmap/items/{mine.id}", json={"duplicate_of_id": foreign.id}, headers=_headers(admin))
    assert r.status_code == 200


def test_duplicate_loop_rejected_and_link_cleared(client, admin, db):
    a = _item(db, title="A", club_id=admin.club_id)
    b = _item(db, title="B", club_id=admin.club_id)
    h = _headers(admin)
    assert client.patch(f"/api/v1/roadmap/items/{a.id}", json={"duplicate_of_id": b.id}, headers=h).status_code == 200
    r = client.patch(f"/api/v1/roadmap/items/{b.id}", json={"duplicate_of_id": a.id}, headers=h)
    assert r.status_code == 400
    # Moving a duplicate back to another status drops the stale link.
    r = client.patch(f"/api/v1/roadmap/items/{a.id}", json={"status": "planned"}, headers=h)
    assert r.status_code == 200
    assert r.json()["duplicate_of_id"] is None


def test_duplicate_votes_count_for_main_item(client, user, second_user, admin, db):
    main = _item(db, title="Haupt", club_id=user.club_id)
    dup = _item(db, title="Doppelt", club_id=user.club_id)
    db.add_all([
        RoadmapVote(item_id=main.id, user_id=user.id),
        RoadmapVote(item_id=dup.id, user_id=user.id),         # same voter must not count twice
        RoadmapVote(item_id=dup.id, user_id=second_user.id),
    ])
    db.commit()
    client.patch(f"/api/v1/roadmap/items/{dup.id}", json={"duplicate_of_id": main.id}, headers=_headers(admin))
    rows = {x["id"]: x for x in client.get("/api/v1/roadmap", headers=_headers(admin)).json()}
    assert rows[main.id]["vote_count"] == 2
    assert rows[dup.id]["vote_count"] == 2


def test_vote_closed_on_rejected_but_withdrawable(client, user, auth_headers, db):
    item = _item(db, status="rejected", club_id=user.club_id)
    assert client.post(f"/api/v1/roadmap/items/{item.id}/vote", headers=auth_headers).status_code == 400
    db.add(RoadmapVote(item_id=item.id, user_id=user.id))
    db.commit()
    r = client.post(f"/api/v1/roadmap/items/{item.id}/vote", headers=auth_headers)
    assert r.status_code == 200 and r.json()["has_voted"] is False


def test_vote_race_is_not_a_500(client, user, auth_headers, db, monkeypatch):
    item = _item(db, club_id=user.club_id)

    # A concurrent request stores the vote between our existence check and our insert.
    real_commit = db.commit
    state = {"raised": False}

    def racing_commit():
        if not state["raised"] and any(isinstance(o, RoadmapVote) for o in db.new):
            state["raised"] = True
            from sqlalchemy.exc import IntegrityError
            raise IntegrityError("insert", {}, Exception("unique"))
        return real_commit()

    monkeypatch.setattr(db, "commit", racing_commit, raising=False)
    r = client.post(f"/api/v1/roadmap/items/{item.id}/vote", headers=auth_headers)
    assert state["raised"], "the endpoint never hit the simulated race"
    assert r.status_code == 200


def test_field_length_validation(client, user, auth_headers, db):
    h = auth_headers
    assert client.post("/api/v1/roadmap/items", json={"title": "ok", "description": "x" * 4001}, headers=h).status_code == 400
    assert client.post("/api/v1/roadmap/items", json={"title": "ok", "category": "c" * 51}, headers=h).status_code == 400
    assert client.post("/api/v1/roadmap/items", json={"title": "ok", "tags": ",".join(f"t{i}" for i in range(9))}, headers=h).status_code == 400
    assert client.post("/api/v1/roadmap/items", json={"title": "ok", "tags": "x" * 31}, headers=h).status_code == 400
    item = _item(db, club_id=user.club_id, created_by_user_id=user.id)
    assert client.patch(f"/api/v1/roadmap/items/{item.id}", json={"title": "A" * 201}, headers=h).status_code == 400


def test_tags_are_normalized(client, auth_headers):
    r = client.post("/api/v1/roadmap/items", json={"title": "Tags", "tags": " ui, #UI , kasse ,, "}, headers=auth_headers)
    assert r.status_code == 201
    assert r.json()["tags"] == ["ui", "kasse"]


def test_create_is_rate_limited(client, auth_headers):
    for i in range(roadmap_api.CREATE_LIMIT_PER_HOUR):
        assert client.post("/api/v1/roadmap/items", json={"title": f"Idee {i}"}, headers=auth_headers).status_code == 201
    assert client.post("/api/v1/roadmap/items", json={"title": "Zu viel"}, headers=auth_headers).status_code == 429


def test_tag_filter_matches_exact_tag(client, user, auth_headers, db):
    _item(db, title="UI", club_id=user.club_id, tags="ui, kasse")
    _item(db, title="Build", club_id=user.club_id, tags="build")
    titles = [x["title"] for x in client.get("/api/v1/roadmap?tag=ui", headers=auth_headers).json()]
    assert titles == ["UI"]


def test_list_pagination(client, user, auth_headers, db):
    for i in range(5):
        _item(db, title=f"P{i}", club_id=user.club_id)
    page1 = client.get("/api/v1/roadmap?limit=2", headers=auth_headers).json()
    page2 = client.get("/api/v1/roadmap?limit=2&offset=2", headers=auth_headers).json()
    assert len(page1) == 2 and len(page2) == 2
    assert {x["id"] for x in page1}.isdisjoint({x["id"] for x in page2})
    assert client.get("/api/v1/roadmap?limit=0", headers=auth_headers).status_code == 422
    assert client.get("/api/v1/roadmap?limit=501", headers=auth_headers).status_code == 422


def test_author_cannot_edit_after_status_change(client, user, auth_headers, db):
    item = _item(db, status="planned", club_id=user.club_id, created_by_user_id=user.id)
    r = client.patch(f"/api/v1/roadmap/items/{item.id}", json={"title": "Neu"}, headers=auth_headers)
    assert r.status_code == 403


def test_delete_removes_comments(client, user, auth_headers, db):
    item = _item(db, club_id=user.club_id, created_by_user_id=user.id)
    db.add(Comment(parent_type="roadmap", parent_id=item.id, text="Hallo", created_by=user.id))
    db.commit()
    assert client.delete(f"/api/v1/roadmap/items/{item.id}", headers=auth_headers).status_code == 200
    assert db.query(Comment).filter(Comment.parent_type == "roadmap", Comment.parent_id == item.id).count() == 0


def test_status_change_notifies_author(client, user, admin, db, monkeypatch):
    calls = []
    monkeypatch.setattr(roadmap_api, "push_to_user", lambda db_, uid, title, body, url, category="", **kw: calls.append((uid, body, url, category)))
    item = _item(db, club_id=user.club_id, created_by_user_id=user.id, title="Bier")
    h = _headers(admin)
    assert client.patch(f"/api/v1/roadmap/items/{item.id}", json={"status": "planned"}, headers=h).status_code == 200
    assert calls and calls[0][0] == user.id and "Geplant" in calls[0][1] and calls[0][3] == "roadmap"
    # pinning alone does not notify; a new admin note does
    n = len(calls)
    client.patch(f"/api/v1/roadmap/items/{item.id}", json={"is_pinned": True}, headers=h)
    assert len(calls) == n
    client.patch(f"/api/v1/roadmap/items/{item.id}", json={"admin_notes": "Kommt bald"}, headers=h)
    assert len(calls) == n + 1


def test_own_status_change_does_not_notify_self(client, admin, db, monkeypatch):
    calls = []
    monkeypatch.setattr(roadmap_api, "push_to_user", lambda *a, **k: calls.append(a))
    item = _item(db, club_id=admin.club_id, created_by_user_id=admin.id)
    client.patch(f"/api/v1/roadmap/items/{item.id}", json={"status": "planned"}, headers=_headers(admin))
    assert calls == []


def test_completing_stamps_deployed_version(client, admin, db):
    from api.v1.roadmap import _deployed_version

    item = _item(db, club_id=admin.club_id, created_by_user_id=admin.id, status="planned", target_version="2.0")
    r = client.patch(f"/api/v1/roadmap/items/{item.id}", json={"status": "completed", "target_version": "2.0"}, headers=_headers(admin))
    assert r.status_code == 200
    assert r.json()["target_version"] == _deployed_version()


def test_completing_keeps_explicit_version(client, admin, db):
    item = _item(db, club_id=admin.club_id, created_by_user_id=admin.id, status="planned", target_version="2.0")
    r = client.patch(f"/api/v1/roadmap/items/{item.id}", json={"status": "completed", "target_version": "1.50"}, headers=_headers(admin))
    assert r.json()["target_version"] == "1.50"


def test_get_single_roadmap_item_and_filters(client, user, superadmin, auth_headers, db):
    _item(
        db,
        title="Bank-Import CAMT",
        description="Kontoauszug einlesen",
        status="planned",
        category="kasse",
        tags="import, csv",
        is_official=True,
        is_pinned=True,
        target_version="2.1",
    )
    other = _item(
        db,
        title="Dark Mode Tweaks",
        description="Farben anpassen",
        status="idea",
        category="design",
        club_id=user.club_id,
    )

    r_single = client.get(f"/api/v1/roadmap/items/{other.id}", headers=auth_headers)
    assert r_single.status_code == 200
    assert r_single.json()["title"] == "Dark Mode Tweaks"
    assert client.get("/api/v1/roadmap/items/999999", headers=auth_headers).status_code == 404

    assert [x["title"] for x in client.get("/api/v1/roadmap?search=kontoauszug", headers=auth_headers).json()] == ["Bank-Import CAMT"]
    assert [x["title"] for x in client.get("/api/v1/roadmap?is_official=true", headers=auth_headers).json()] == ["Bank-Import CAMT"]
    assert [x["title"] for x in client.get("/api/v1/roadmap?is_pinned=true", headers=auth_headers).json()] == ["Bank-Import CAMT"]
    assert [x["title"] for x in client.get("/api/v1/roadmap?target_version=2.1", headers=auth_headers).json()] == ["Bank-Import CAMT"]


def test_superadmin_creates_and_promotes_official_items_without_rate_limit(client, user, admin, superadmin, db):
    r_member_official = client.post(
        "/api/v1/roadmap/items",
        json={"title": "Member Official", "is_official": True},
        headers=_headers(user),
    )
    assert r_member_official.status_code == 403

    r_admin_official = client.post(
        "/api/v1/roadmap/items",
        json={"title": "Admin Official", "is_official": True},
        headers=_headers(admin),
    )
    assert r_admin_official.status_code == 403

    r_member_status = client.post(
        "/api/v1/roadmap/items",
        json={"title": "Member Planned", "status": "planned"},
        headers=_headers(user),
    )
    assert r_member_status.status_code == 403

    h_super = _headers(superadmin)
    for i in range(roadmap_api.CREATE_LIMIT_PER_HOUR + 2):
        r = client.post(
            "/api/v1/roadmap/items",
            json={
                "title": f"Official Milestone {i}",
                "status": "planned",
                "is_official": True,
                "is_pinned": i == 0,
                "target_version": "2.2",
                "admin_notes": "Migrated from repo",
            },
            headers=h_super,
        )
        assert r.status_code == 201
        data = r.json()
        assert data["is_official"] is True
        assert data["club_id"] is None
        assert data["author_name"] == "Kegelkasse Team"
        assert data["status"] == "planned"
        assert data["target_version"] == "2.2"

    # Promote a community item to official (superadmin only)
    community = _item(db, title="Community Gem", club_id=user.club_id, created_by_user_id=user.id)
    assert client.patch(
        f"/api/v1/roadmap/items/{community.id}",
        json={"is_official": True},
        headers=_headers(admin),
    ).status_code == 403

    r_promo = client.patch(
        f"/api/v1/roadmap/items/{community.id}",
        json={"is_official": True},
        headers=h_super,
    )
    assert r_promo.status_code == 200
    assert r_promo.json()["is_official"] is True
    assert r_promo.json()["club_id"] is None


def test_roadmap_item_numbers_ascending_search_and_filter(client, user, admin, auth_headers, db):
    r1 = client.post("/api/v1/roadmap/items", json={"title": "Erster Wunsch"}, headers=auth_headers)
    r2 = client.post("/api/v1/roadmap/items", json={"title": "Zweiter Wunsch"}, headers=auth_headers)
    r3 = client.post("/api/v1/roadmap/items", json={"title": "Dritter Wunsch"}, headers=auth_headers)
    assert r1.status_code == 201 and r2.status_code == 201 and r3.status_code == 201

    n1, n2, n3 = r1.json()["number"], r2.json()["number"], r3.json()["number"]
    assert n2 == n1 + 1
    assert n3 == n2 + 1

    # Deleting the middle item keeps numbers stable and the next item keeps ascending.
    assert client.delete(f"/api/v1/roadmap/items/{r2.json()['id']}", headers=auth_headers).status_code == 200
    r4 = client.post("/api/v1/roadmap/items", json={"title": "Vierter Wunsch"}, headers=auth_headers)
    assert r4.status_code == 201
    assert r4.json()["number"] == n3 + 1

    # Duplicate exposes duplicate_of_number
    r_dup = client.patch(
        f"/api/v1/roadmap/items/{r4.json()['id']}",
        json={"duplicate_of_id": r1.json()["id"]},
        headers=_headers(admin),
    )
    assert r_dup.status_code == 200
    assert r_dup.json()["duplicate_of_number"] == n1

    # Filter by exact number and search by N / #N / RN
    by_num = client.get(f"/api/v1/roadmap?number={n3}", headers=auth_headers).json()
    assert [x["title"] for x in by_num] == ["Dritter Wunsch"]

    for query in (str(n3), f"#{n3}", f"R{n3}", f"r{n3}"):
        found = client.get("/api/v1/roadmap", params={"search": query}, headers=auth_headers).json()
        assert [x["title"] for x in found] == ["Dritter Wunsch"]


def test_migration_095_backfills_roadmap_numbers_in_id_order():
    import importlib.util
    from pathlib import Path
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import create_engine, inspect, text

    path = Path(__file__).resolve().parent.parent / "alembic" / "versions" / "095_roadmap_item_number.py"
    spec = importlib.util.spec_from_file_location("migration_095", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE roadmap_item ("
            "id INTEGER PRIMARY KEY, "
            "title VARCHAR(200) NOT NULL, "
            "status VARCHAR(20) NOT NULL DEFAULT 'idea'"
            ")"
        ))
        conn.execute(text("INSERT INTO roadmap_item (id, title) VALUES (2, 'Alpha'), (5, 'Beta'), (9, 'Gamma')"))

        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            migration.upgrade()

        rows = conn.execute(text("SELECT id, number FROM roadmap_item ORDER BY id ASC")).fetchall()
        assert [(r[0], r[1]) for r in rows] == [(2, 1), (5, 2), (9, 3)]

        cols = {c["name"]: c for c in inspect(conn).get_columns("roadmap_item")}
        assert cols["number"]["nullable"] is False
        indexes = {idx["name"]: idx for idx in inspect(conn).get_indexes("roadmap_item")}
        assert indexes["ix_roadmap_item_number"]["unique"] in (1, True)


def test_completed_at_lifecycle(client, admin, db):
    h = _headers(admin)
    # New idea has no completed_at
    r_create = client.post("/api/v1/roadmap/items", json={"title": "Noch offen"}, headers=h)
    assert r_create.status_code == 201
    item_id = r_create.json()["id"]
    assert r_create.json()["completed_at"] is None

    # Moving to completed stamps completed_at
    r_done = client.patch(f"/api/v1/roadmap/items/{item_id}", json={"status": "completed"}, headers=h)
    assert r_done.status_code == 200
    first_completed_at = r_done.json()["completed_at"]
    assert first_completed_at is not None

    # Editing an already-completed item preserves completed_at
    r_edit = client.patch(
        f"/api/v1/roadmap/items/{item_id}",
        json={"admin_notes": "Nachtrag zur Auslieferung"},
        headers=h,
    )
    assert r_edit.status_code == 200
    assert r_edit.json()["completed_at"] == first_completed_at

    # Moving out of completed clears completed_at
    r_reopen = client.patch(f"/api/v1/roadmap/items/{item_id}", json={"status": "in_progress"}, headers=h)
    assert r_reopen.status_code == 200
    assert r_reopen.json()["completed_at"] is None

    # Creating directly as completed sets completed_at immediately
    r_direct = client.post(
        "/api/v1/roadmap/items",
        json={"title": "Direkt fertig", "status": "completed"},
        headers=h,
    )
    assert r_direct.status_code == 201
    assert r_direct.json()["completed_at"] is not None


def test_rejection_requires_reason_and_keeps_legacy_working(client, admin, db):
    h = _headers(admin)

    # Creating as rejected without admin_notes fails
    r_create_bad = client.post(
        "/api/v1/roadmap/items",
        json={"title": "Abgelehnt ohne Grund", "status": "rejected"},
        headers=h,
    )
    assert r_create_bad.status_code == 400

    # Creating as rejected with admin_notes succeeds
    r_create_ok = client.post(
        "/api/v1/roadmap/items",
        json={"title": "Abgelehnt mit Grund", "status": "rejected", "admin_notes": "Passt nicht ins Konzept"},
        headers=h,
    )
    assert r_create_ok.status_code == 201
    assert r_create_ok.json()["admin_notes"] == "Passt nicht ins Konzept"

    # Moving an idea to rejected without admin_notes fails
    idea = _item(db, title="Offene Idee", status="idea", club_id=admin.club_id)
    r_reject_bad = client.patch(
        f"/api/v1/roadmap/items/{idea.id}",
        json={"status": "rejected"},
        headers=h,
    )
    assert r_reject_bad.status_code == 400

    # Moving an idea to rejected with admin_notes succeeds
    r_reject_ok = client.patch(
        f"/api/v1/roadmap/items/{idea.id}",
        json={"status": "rejected", "admin_notes": "Zu hoher Pflegeaufwand"},
        headers=h,
    )
    assert r_reject_ok.status_code == 200
    assert r_reject_ok.json()["status"] == "rejected"
    assert r_reject_ok.json()["admin_notes"] == "Zu hoher Pflegeaufwand"

    # Existing admin_notes on an item also satisfy the requirement
    idea_with_note = _item(
        db, title="Idee mit Notiz", status="idea", club_id=admin.club_id, admin_notes="Bereits begründet"
    )
    r_reject_existing = client.patch(
        f"/api/v1/roadmap/items/{idea_with_note.id}",
        json={"status": "rejected"},
        headers=h,
    )
    assert r_reject_existing.status_code == 200

    # Legacy rejected item without admin_notes can still be listed and edited (e.g. pinned)
    legacy = _item(db, title="Altbestand abgelehnt", status="rejected", club_id=admin.club_id, admin_notes=None)
    r_list = client.get("/api/v1/roadmap?status=rejected", headers=h)
    assert r_list.status_code == 200
    assert any(x["id"] == legacy.id and x["admin_notes"] is None for x in r_list.json())
    r_pin = client.patch(f"/api/v1/roadmap/items/{legacy.id}", json={"is_pinned": True}, headers=h)
    assert r_pin.status_code == 200
    assert r_pin.json()["is_pinned"] is True


def test_roadmap_sorting_per_status_and_overrides(client, user, second_user, admin, auth_headers, db):
    from datetime import datetime, timedelta, timezone

    base = datetime(2026, 6, 1, 12, 0, tzinfo=timezone.utc)

    # Ideas: test pinned first, then votes desc, tie-breaker newer created_at desc
    _item(db, title="Idea Pinned", status="idea", club_id=user.club_id, is_pinned=True, created_at=base)
    idea_top = _item(db, title="Idea Top", status="idea", club_id=user.club_id, created_at=base + timedelta(days=1))
    idea_tie_old = _item(db, title="Idea Tie Old", status="idea", club_id=user.club_id, created_at=base + timedelta(days=2))
    idea_tie_new = _item(db, title="Idea Tie New", status="idea", club_id=user.club_id, created_at=base + timedelta(days=5))

    db.add_all([
        RoadmapVote(item_id=idea_top.id, user_id=user.id),
        RoadmapVote(item_id=idea_top.id, user_id=second_user.id),
        RoadmapVote(item_id=idea_tie_old.id, user_id=user.id),
        RoadmapVote(item_id=idea_tie_new.id, user_id=user.id),
    ])

    # Completed: default sorts by completed_at desc (not votes, not updated_at), pinned first
    comp_old = _item(
        db,
        title="Comp Old",
        status="completed",
        club_id=user.club_id,
        created_at=base,
        completed_at=base + timedelta(days=1),
        updated_at=base + timedelta(days=30),
    )
    _item(
        db,
        title="Comp New",
        status="completed",
        club_id=user.club_id,
        created_at=base,
        completed_at=base + timedelta(days=10),
        updated_at=base + timedelta(days=10),
    )
    db.add_all([
        RoadmapVote(item_id=comp_old.id, user_id=user.id),
        RoadmapVote(item_id=comp_old.id, user_id=second_user.id),
    ])

    # Rejected: default sorts by created_at desc
    rej_old = _item(
        db, title="Rej Old", status="rejected", club_id=user.club_id, admin_notes="Alt", created_at=base + timedelta(days=1)
    )
    _item(
        db, title="Rej New", status="rejected", club_id=user.club_id, admin_notes="Neu", created_at=base + timedelta(days=8)
    )
    db.add_all([
        RoadmapVote(item_id=rej_old.id, user_id=user.id),
        RoadmapVote(item_id=rej_old.id, user_id=second_user.id),
    ])
    db.commit()

    # Default sort for idea
    ideas = [x["title"] for x in client.get("/api/v1/roadmap?status=idea", headers=auth_headers).json()]
    assert ideas == ["Idea Pinned", "Idea Top", "Idea Tie New", "Idea Tie Old"]

    # Override sort for idea to newest
    ideas_newest = [x["title"] for x in client.get("/api/v1/roadmap?status=idea&sort=newest", headers=auth_headers).json()]
    assert ideas_newest == ["Idea Pinned", "Idea Tie New", "Idea Tie Old", "Idea Top"]

    # Default sort for completed -> completed_at desc
    completed = [x["title"] for x in client.get("/api/v1/roadmap?status=completed", headers=auth_headers).json()]
    assert completed == ["Comp New", "Comp Old"]

    # Override sort for completed -> votes desc
    completed_votes = [x["title"] for x in client.get("/api/v1/roadmap?status=completed&sort=votes", headers=auth_headers).json()]
    assert completed_votes == ["Comp Old", "Comp New"]

    # Default sort for rejected -> newest created_at desc
    rejected = [x["title"] for x in client.get("/api/v1/roadmap?status=rejected", headers=auth_headers).json()]
    assert rejected == ["Rej New", "Rej Old"]

    # Default sort for all -> pinned first, then active (idea) -> completed -> rejected
    all_titles = [x["title"] for x in client.get("/api/v1/roadmap", headers=auth_headers).json()]
    assert all_titles[0] == "Idea Pinned"
    assert all_titles.index("Idea Top") < all_titles.index("Comp New") < all_titles.index("Rej New")

    # Invalid sort returns 400
    assert client.get("/api/v1/roadmap?sort=invalid", headers=auth_headers).status_code == 400


def test_migration_098_backfills_completed_at_from_updated_at():
    import importlib.util
    from pathlib import Path
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import create_engine, inspect, text

    path = Path(__file__).resolve().parent.parent / "alembic" / "versions" / "098_roadmap_completed_at.py"
    spec = importlib.util.spec_from_file_location("migration_098", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE roadmap_item ("
            "id INTEGER PRIMARY KEY, "
            "title VARCHAR(200) NOT NULL, "
            "status VARCHAR(20) NOT NULL DEFAULT 'idea', "
            "created_at DATETIME, "
            "updated_at DATETIME"
            ")"
        ))
        conn.execute(text(
            "INSERT INTO roadmap_item (id, title, status, created_at, updated_at) VALUES "
            "(1, 'Done Updated', 'completed', '2026-01-01 10:00:00', '2026-02-15 18:30:00'), "
            "(2, 'Done Fallback', 'completed', '2026-01-05 09:00:00', NULL), "
            "(3, 'Still Idea', 'idea', '2026-01-10 12:00:00', '2026-01-12 12:00:00')"
        ))

        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            migration.upgrade()

        rows = dict(
            conn.execute(text("SELECT id, completed_at FROM roadmap_item ORDER BY id ASC")).fetchall()
        )
        assert rows[1] == "2026-02-15 18:30:00"
        assert rows[2] == "2026-01-05 09:00:00"
        assert rows[3] is None

        indexes = {idx["name"] for idx in inspect(conn).get_indexes("roadmap_item")}
        assert "ix_roadmap_item_completed_at" in indexes

        with Operations.context(ctx):
            migration.downgrade()

        cols = {c["name"] for c in inspect(conn).get_columns("roadmap_item")}
        assert "completed_at" not in cols

