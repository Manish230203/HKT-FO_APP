import base64
import json
import os
import sys
import unittest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi import FastAPI
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.routes.guard_request_routes import router as guard_request_router
from app.database import get_db


def make_token(emp_id: int) -> str:
    payload = json.dumps({"id": emp_id}).encode()
    return "Bearer " + base64.b64encode(payload).decode()


class TestGuardRequestsWorkflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)

        with cls.engine.begin() as conn:
            conn.execute(text("""
                CREATE TABLE DESIGNATION (
                    oid INTEGER PRIMARY KEY,
                    name TEXT
                )
            """))
            conn.execute(text("""
                CREATE TABLE BRANCH (
                    oid INTEGER PRIMARY KEY,
                    name TEXT,
                    COMPANY INTEGER DEFAULT 1
                )
            """))
            conn.execute(text("""
                CREATE TABLE CLIENTT (
                    oid INTEGER PRIMARY KEY,
                    name TEXT,
                    company_vender_code TEXT
                )
            """))
            conn.execute(text("""
                CREATE TABLE SITE (
                    oid INTEGER PRIMARY KEY,
                    name TEXT,
                    CLIENTT INTEGER,
                    BRANCH INTEGER,
                    end_date TEXT
                )
            """))
            conn.execute(text("""
                CREATE TABLE EMPLOYEE (
                    oid INTEGER PRIMARY KEY AUTOINCREMENT,
                    BRANCH INTEGER,
                    DESIGNATION INTEGER,
                    emp_code TEXT,
                    name TEXT,
                    mobile TEXT,
                    date_of_joining TEXT,
                    active INTEGER DEFAULT 1,
                    app_registered INTEGER DEFAULT 0,
                    officer_app_registered INTEGER DEFAULT 0,
                    patrol_app_registered INTEGER DEFAULT 0,
                    SITE INTEGER,
                    COMPANY INTEGER DEFAULT 1
                )
            """))
            conn.execute(text("""
                CREATE TABLE APP_ACCESS_REQUESTS (
                    oid INTEGER PRIMARY KEY AUTOINCREMENT,
                    request_type TEXT NOT NULL DEFAULT 'NEW_USER',
                    existing_employee_oid INTEGER,
                    emp_code TEXT NOT NULL,
                    name TEXT NOT NULL,
                    new_mobile TEXT NOT NULL,
                    site TEXT NOT NULL DEFAULT '',
                    field_officer_oid INTEGER,
                    field_officer_name TEXT,
                    id_photo_url TEXT NOT NULL,
                    FO_status TEXT NOT NULL DEFAULT 'PENDING',
                    Admin_status TEXT NOT NULL DEFAULT 'PENDING',
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                    designation_oid INTEGER,
                    designation TEXT
                )
            """))

            conn.execute(text("INSERT INTO DESIGNATION (oid, name) VALUES (19, 'FIELD OFFICER'), (1, 'SECURITY GUARD')"))
            conn.execute(text("INSERT INTO BRANCH (oid, name, COMPANY) VALUES (1, 'Pune', 1)"))
            conn.execute(text("INSERT INTO CLIENTT (oid, name, company_vender_code) VALUES (10, 'Client Alpha', 'CA'), (20, 'Client Beta', 'CB')"))
            conn.execute(text("""
                INSERT INTO SITE (oid, name, CLIENTT, BRANCH, end_date) VALUES
                (100, 'Alpha Site Active', 10, 1, NULL),
                (101, 'Alpha Site Expired', 10, 1, '2020-01-01'),
                (200, 'Beta Site Active', 20, 1, NULL)
            """))
            conn.execute(text("""
                INSERT INTO EMPLOYEE (oid, BRANCH, DESIGNATION, emp_code, name, mobile, active)
                VALUES
                (5001, 1, 19, 'FO5001', 'Officer One', '9876543210', 1),
                (5002, 1, 1, 'SG5002', 'Guard Two', '9876543211', 1)
            """))
            conn.execute(text("""
                INSERT INTO APP_ACCESS_REQUESTS (
                    oid, request_type, existing_employee_oid, emp_code, name, new_mobile,
                    site, field_officer_oid, field_officer_name, id_photo_url,
                    FO_status, Admin_status, designation_oid, designation
                ) VALUES
                (1, 'NEW_USER', NULL, 'G1001', 'Ramesh Kumar', '9111111111', '', 5001, 'Officer One', '/uploads/g1.jpg', 'PENDING', 'PENDING', 1, 'SECURITY GUARD'),
                (2, 'NEW_USER', NULL, 'G1002', 'Suresh Patil', '9222222222', '', NULL, 'Officer One', '/uploads/g2.jpg', 'PENDING', 'PENDING', 1, 'SECURITY GUARD'),
                (3, 'NEW_USER', NULL, 'G1003', 'Already Assigned', '9333333333', 'Alpha Site Active', 5001, 'Officer One', '/uploads/g3.jpg', 'APPROVED', 'PENDING', 1, 'SECURITY GUARD'),
                (4, 'NEW_USER', NULL, 'G1004', 'Other Officer Guard', '9444444444', '', 7886, 'NITIN DALVI', '/uploads/g4.jpg', 'PENDING', 'PENDING', 1, 'SECURITY GUARD')
            """))

        app = FastAPI()
        app.include_router(guard_request_router, prefix="/api")

        def override_get_db():
            db = cls.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        cls.client = TestClient(app)
        cls.fo_headers = {"Authorization": make_token(5001)}
        cls.guard_headers = {"Authorization": make_token(5002)}

    def test_01_auth_required_and_non_officer_rejected(self):
        r1 = self.client.get("/api/guard-requests/pending-count")
        self.assertEqual(r1.status_code, 401)
        r2 = self.client.get("/api/guard-requests/pending", headers=self.guard_headers)
        self.assertEqual(r2.status_code, 403)

    def test_02_pending_count_and_list(self):
        r_cnt = self.client.get("/api/guard-requests/pending-count", headers=self.fo_headers)
        self.assertEqual(r_cnt.status_code, 200)
        self.assertEqual(r_cnt.json()["count"], 2)

        r_list = self.client.get("/api/guard-requests/pending", headers=self.fo_headers)
        self.assertEqual(r_list.status_code, 200)
        oids = [x["oid"] for x in r_list.json()["requests"]]
        self.assertEqual(set(oids), {1, 2})

        # Request 4 belongs to another officer (7886 / NITIN DALVI) and must be rejected with 403
        r_other = self.client.post(
            "/api/guard-requests/4/assign",
            headers=self.fo_headers,
            json={"client_id": 10, "site_id": 100},
        )
        self.assertEqual(r_other.status_code, 403)

    def test_03_clients_and_active_sites_by_client(self):
        r_clients = self.client.get("/api/guard-requests/clients", headers=self.fo_headers)
        self.assertEqual(r_clients.status_code, 200)
        c_names = {c["name"] for c in r_clients.json()["clients"]}
        self.assertEqual(c_names, {"Client Alpha", "Client Beta"})

        r_sites = self.client.get("/api/guard-requests/sites?client_id=10", headers=self.fo_headers)
        self.assertEqual(r_sites.status_code, 200)
        s_names = {s["name"] for s in r_sites.json()["sites"]}
        self.assertEqual(s_names, {"Alpha Site Active", "Alpha Site Expired"})

    def test_04_reject_client_site_mismatch(self):
        r_bad = self.client.post(
            "/api/guard-requests/1/assign",
            headers=self.fo_headers,
            json={"client_id": 10, "site_id": 200},
        )
        self.assertEqual(r_bad.status_code, 400)

    def test_05_assign_and_prevent_duplicate_assignment(self):
        r_ok = self.client.post(
            "/api/guard-requests/1/assign",
            headers=self.fo_headers,
            json={"client_id": 10, "site_id": 100},
        )
        self.assertEqual(r_ok.status_code, 200)
        req = r_ok.json()["request"]
        self.assertEqual(req["site"], "Alpha Site Active")
        self.assertEqual(req["field_officer_oid"], 5001)
        self.assertEqual(req["field_officer_name"], "Officer One")
        self.assertEqual(req["FO_status"], "APPROVED")
        self.assertEqual(req["Admin_status"], "PENDING")

        # Duplicate assignment must fail with 409
        r_dup = self.client.post(
            "/api/guard-requests/1/assign",
            headers=self.fo_headers,
            json={"client_id": 10, "site_id": 100},
        )
        self.assertEqual(r_dup.status_code, 409)

    def test_06_admin_approve_and_prevent_duplicate_employee(self):
        r_admin_list = self.client.get("/api/admin/guard-requests?admin_status=PENDING", headers=self.fo_headers)
        self.assertEqual(r_admin_list.status_code, 200)
        oids = {r["oid"] for r in r_admin_list.json()["requests"]}
        self.assertIn(1, oids)
        self.assertIn(3, oids)

        r_approve = self.client.post("/api/admin/guard-requests/1/approve", headers=self.fo_headers)
        self.assertEqual(r_approve.status_code, 200)
        emp_oid = r_approve.json()["employee_oid"]
        self.assertIsNotNone(emp_oid)

        # Verify FO_status stayed APPROVED and Admin_status became APPROVED
        with self.SessionLocal() as db:
            row = db.execute(text("SELECT FO_status, Admin_status, existing_employee_oid FROM APP_ACCESS_REQUESTS WHERE oid = 1")).fetchone()
            self.assertEqual(row[0], "APPROVED")
            self.assertEqual(row[1], "APPROVED")
            self.assertEqual(row[2], emp_oid)

        # Re-approving must return 409 and not duplicate employee
        r_reapprove = self.client.post("/api/admin/guard-requests/1/approve", headers=self.fo_headers)
        self.assertEqual(r_reapprove.status_code, 409)

    def test_07_admin_reject_preserves_fo_status(self):
        r_reject = self.client.post(
            "/api/admin/guard-requests/3/reject",
            headers=self.fo_headers,
            json={"remarks": "Incomplete document"},
        )
        self.assertEqual(r_reject.status_code, 200)
        with self.SessionLocal() as db:
            row = db.execute(text("SELECT FO_status, Admin_status FROM APP_ACCESS_REQUESTS WHERE oid = 3")).fetchone()
            self.assertEqual(row[0], "APPROVED")
            self.assertEqual(row[1], "REJECTED")


if __name__ == "__main__":
    unittest.main()
