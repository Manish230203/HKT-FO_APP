from fastapi import APIRouter, Depends, HTTPException, Header, Query
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session
from typing import Optional, Dict, Any
from datetime import date
import base64
import json

from app.database import get_db

router = APIRouter(tags=["New Guard Requests"])

RESTRICTED_NON_OFFICER_ROLES = {
    "S/G", "GUARD", "SECURITY GUARD", "SUPER GUARD", "LS/G", "L/SG", "ESM S/G", "ESCO/G", "H/G",
    "BOUNCER", "GUN MAN", "HK BOY", "HK LADY", "HK/SUP", "MALI", "PLUMBER", "ELECTRICIAN",
    "CARPENTER", "HELPER", "LOADER", "RECEP", "RECEPTIONIST", "FITTER/WELDER", "DRIVER",
    "LMV DRIVER", "HMV DRIVER", "PEON", "HOUSEKEEPING", "ACCOUNTANT", "OFFI BOY", "OFFI LADY",
}


def get_authenticated_officer(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Resolve and verify the authenticated Field Officer from the Bearer token."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")

    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = json.loads(base64.b64decode(token.encode()).decode())
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid authentication token.")

    emp_identifier = payload.get("id") or payload.get("empOid") or payload.get("employee_id")
    if not emp_identifier:
        raise HTTPException(status_code=401, detail="Invalid session payload.")

    row = db.execute(
        text("""
            SELECT e.oid, e.name, e.emp_code, e.active, e.BRANCH as branch_id,
                   b.name as branch_name, d.name as role_name
            FROM EMPLOYEE e
            LEFT JOIN BRANCH b ON e.BRANCH = b.oid
            LEFT JOIN DESIGNATION d ON e.DESIGNATION = d.oid
            WHERE e.oid = :ident OR e.emp_code = :ident
            LIMIT 1
        """),
        {"ident": str(emp_identifier)},
    ).mappings().first()

    if not row:
        raise HTTPException(status_code=401, detail="Authenticated officer not found.")

    if row["active"] == 0 or row["active"] is None:
        raise HTTPException(status_code=403, detail="Officer account is inactive.")

    role_name = (row.get("role_name") or "").upper().strip()
    if any(
        r == role_name or role_name.startswith(r + " ") or role_name.endswith(" " + r)
        for r in RESTRICTED_NON_OFFICER_ROLES
    ):
        raise HTTPException(
            status_code=403,
            detail="Access Restricted: Only Field Officers can access guard requests.",
        )

    return {
        "oid": int(row["oid"]),
        "name": str(row["name"] or ""),
        "emp_code": str(row["emp_code"] or ""),
        "branch_id": row["branch_id"],
        "branch_name": str(row["branch_name"] or "").strip() or None,
    }


def _serialize_request(row: Dict[str, Any]) -> Dict[str, Any]:
    created_at = row.get("created_at")
    return {
        "oid": row["oid"],
        "request_type": row["request_type"],
        "existing_employee_oid": row["existing_employee_oid"],
        "emp_code": row["emp_code"],
        "name": row["name"],
        "new_mobile": row["new_mobile"],
        "site": row["site"],
        "field_officer_oid": row["field_officer_oid"],
        "field_officer_name": row["field_officer_name"],
        "id_photo_url": row["id_photo_url"],
        "FO_status": row["FO_status"],
        "Admin_status": row["Admin_status"],
        "created_at": created_at.isoformat() if hasattr(created_at, "isoformat") else str(created_at or ""),
        "designation_oid": row["designation_oid"],
        "designation": row["designation"],
    }


class GuardAssignmentPayload(BaseModel):
    client_id: int
    site_id: int


class AdminRejectPayload(BaseModel):
    remarks: Optional[str] = None


@router.get("/guard-requests/pending-count")
def get_pending_guard_requests_count(
    officer: Dict[str, Any] = Depends(get_authenticated_officer),
    db: Session = Depends(get_db),
):
    """Return count of NEW_USER requests awaiting assignment for the authenticated Field Officer."""
    count = db.execute(
        text("""
            SELECT COUNT(*)
            FROM APP_ACCESS_REQUESTS
            WHERE request_type = 'NEW_USER'
              AND FO_status = 'PENDING'
              AND Admin_status = 'PENDING'
              AND (
                field_officer_oid = :fo_oid
                OR (:fo_name != '' AND LOWER(TRIM(COALESCE(field_officer_name, ''))) = LOWER(TRIM(:fo_name)))
              )
        """),
        {"fo_oid": int(officer["oid"]), "fo_name": str(officer["name"] or "")},
    ).scalar() or 0
    return {"success": True, "count": int(count)}


@router.get("/guard-requests/pending")
def get_pending_guard_requests(
    officer: Dict[str, Any] = Depends(get_authenticated_officer),
    db: Session = Depends(get_db),
):
    """Fetch NEW_USER requests where FO_status = 'PENDING' and Admin_status = 'PENDING' for the authenticated Field Officer."""
    rows = db.execute(
        text("""
            SELECT oid, request_type, existing_employee_oid, emp_code, name, new_mobile,
                   site, field_officer_oid, field_officer_name, id_photo_url,
                   FO_status, Admin_status, created_at, designation_oid, designation
            FROM APP_ACCESS_REQUESTS
            WHERE request_type = 'NEW_USER'
              AND FO_status = 'PENDING'
              AND Admin_status = 'PENDING'
              AND (
                field_officer_oid = :fo_oid
                OR (:fo_name != '' AND LOWER(TRIM(COALESCE(field_officer_name, ''))) = LOWER(TRIM(:fo_name)))
              )
            ORDER BY created_at DESC
        """),
        {"fo_oid": int(officer["oid"]), "fo_name": str(officer["name"] or "")},
    ).mappings().all()
    return {
        "success": True,
        "requests": [_serialize_request(dict(r)) for r in rows],
    }


@router.get("/guard-requests/approved")
def get_approved_guard_requests(
    officer: Dict[str, Any] = Depends(get_authenticated_officer),
    db: Session = Depends(get_db),
):
    """Fetch NEW_USER requests where FO_status = 'APPROVED' for the authenticated Field Officer."""
    rows = db.execute(
        text("""
            SELECT oid, request_type, existing_employee_oid, emp_code, name, new_mobile,
                   site, field_officer_oid, field_officer_name, id_photo_url,
                   FO_status, Admin_status, created_at, designation_oid, designation
            FROM APP_ACCESS_REQUESTS
            WHERE request_type = 'NEW_USER'
              AND FO_status = 'APPROVED'
              AND (
                field_officer_oid = :fo_oid
                OR (:fo_name != '' AND LOWER(TRIM(COALESCE(field_officer_name, ''))) = LOWER(TRIM(:fo_name)))
              )
            ORDER BY created_at DESC
        """),
        {"fo_oid": int(officer["oid"]), "fo_name": str(officer["name"] or "")},
    ).mappings().all()
    return {
        "success": True,
        "requests": [_serialize_request(dict(r)) for r in rows],
    }


@router.get("/guard-requests/clients")
def get_guard_assignment_clients(
    officer: Dict[str, Any] = Depends(get_authenticated_officer),
    db: Session = Depends(get_db),
):
    """Fetch active clients from CLIENTT master (scoped to officer's branch when present)."""
    branch_name = officer.get("branch_name")
    if branch_name:
        rows = db.execute(
            text("""
                SELECT DISTINCT cl.oid as id, cl.name, cl.company_vender_code as code, sb.name as branch_name
                FROM CLIENTT cl
                JOIN SITE s ON s.CLIENTT = cl.oid
                JOIN BRANCH sb ON s.BRANCH = sb.oid
                WHERE LOWER(TRIM(sb.name)) = LOWER(TRIM(:bname))
                ORDER BY cl.name ASC
            """),
            {"bname": branch_name},
        ).mappings().all()
    else:
        rows = db.execute(
            text("SELECT oid as id, name, company_vender_code as code FROM CLIENTT ORDER BY name ASC")
        ).mappings().all()

    return {
        "success": True,
        "clients": [
            {
                "id": r["id"],
                "name": r["name"],
                "code": r.get("code") or "",
                "branch_name": r.get("branch_name"),
            }
            for r in rows
        ],
    }


@router.get("/guard-requests/sites")
def get_guard_assignment_sites(
    client_id: int = Query(..., description="Selected client OID"),
    officer: Dict[str, Any] = Depends(get_authenticated_officer),
    db: Session = Depends(get_db),
):
    """Fetch all sites belonging to the selected client in the officer's assigned branch."""
    branch_name = officer.get("branch_name")
    params: Dict[str, Any] = {"client_id": int(client_id)}
    branch_clause = ""
    if branch_name:
        branch_clause = " AND LOWER(TRIM(b.name)) = LOWER(TRIM(:bname))"
        params["bname"] = branch_name

    rows = db.execute(
        text(f"""
            SELECT s.oid as id, s.name, s.CLIENTT as client_id, cl.name as client_name, b.name as branch_name
            FROM SITE s
            LEFT JOIN CLIENTT cl ON s.CLIENTT = cl.oid
            LEFT JOIN BRANCH b ON s.BRANCH = b.oid
            WHERE s.CLIENTT = :client_id
              {branch_clause}
            ORDER BY s.name ASC
        """),
        params,
    ).mappings().all()

    return {
        "success": True,
        "sites": [
            {
                "id": r["id"],
                "name": r["name"],
                "client_id": r["client_id"],
                "client_name": r["client_name"],
                "branch_name": r["branch_name"],
            }
            for r in rows
        ],
    }


@router.post("/guard-requests/{request_oid}/assign")
def assign_guard_request(
    request_oid: int,
    payload: GuardAssignmentPayload,
    officer: Dict[str, Any] = Depends(get_authenticated_officer),
    db: Session = Depends(get_db),
):
    """Assign an active site to a pending NEW_USER request and set FO_status = 'APPROVED'."""
    site_row = db.execute(
        text("""
            SELECT s.oid, s.name, s.CLIENTT as client_id
            FROM SITE s
            WHERE s.oid = :site_id
              AND s.CLIENTT = :client_id
            LIMIT 1
        """),
        {"site_id": int(payload.site_id), "client_id": int(payload.client_id)},
    ).mappings().first()

    if not site_row:
        raise HTTPException(
            status_code=400,
            detail="Selected site is invalid, inactive, or does not belong to the selected client.",
        )

    existing = db.execute(
        text("SELECT oid, request_type, FO_status, Admin_status, field_officer_oid, field_officer_name FROM APP_ACCESS_REQUESTS WHERE oid = :oid LIMIT 1"),
        {"oid": int(request_oid)},
    ).mappings().first()

    if not existing:
        raise HTTPException(status_code=404, detail="Guard request not found.")

    if existing["request_type"] != "NEW_USER":
        raise HTTPException(status_code=400, detail="Only NEW_USER requests can be assigned here.")

    req_fo_oid = existing.get("field_officer_oid")
    req_fo_name = str(existing.get("field_officer_name") or "").strip().lower()
    auth_fo_name = str(officer.get("name") or "").strip().lower()
    if (req_fo_oid is not None or req_fo_name) and req_fo_oid != int(officer["oid"]) and (not auth_fo_name or req_fo_name != auth_fo_name):
        raise HTTPException(
            status_code=403,
            detail="You are not authorized to assign a request raised for another Field Officer.",
        )

    if existing["FO_status"] != "PENDING" or existing["Admin_status"] != "PENDING":
        raise HTTPException(
            status_code=409,
            detail="This request has already been processed and cannot be reassigned.",
        )

    try:
        res = db.execute(
            text("""
                UPDATE APP_ACCESS_REQUESTS
                SET site = :site_name,
                    field_officer_oid = :fo_oid,
                    field_officer_name = :fo_name,
                    FO_status = 'APPROVED'
                WHERE oid = :request_oid
                  AND request_type = 'NEW_USER'
                  AND FO_status = 'PENDING'
                  AND Admin_status = 'PENDING'
            """),
            {
                "site_name": str(site_row["name"]),
                "fo_oid": int(officer["oid"]),
                "fo_name": str(officer["name"]),
                "request_oid": int(request_oid),
            },
        )
        if res.rowcount != 1:
            db.rollback()
            raise HTTPException(
                status_code=409,
                detail="Assignment conflict: request was already processed.",
            )
        db.commit()
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to assign guard request: {exc}")

    updated = db.execute(
        text("""
            SELECT oid, request_type, existing_employee_oid, emp_code, name, new_mobile,
                   site, field_officer_oid, field_officer_name, id_photo_url,
                   FO_status, Admin_status, created_at, designation_oid, designation
            FROM APP_ACCESS_REQUESTS
            WHERE oid = :oid
            LIMIT 1
        """),
        {"oid": int(request_oid)},
    ).mappings().first()

    return {
        "success": True,
        "message": "Guard site assignment submitted to Admin for approval.",
        "request": _serialize_request(dict(updated)),
    }


@router.get("/admin/guard-requests")
def get_admin_guard_requests(
    admin_status: Optional[str] = Query("PENDING"),
    officer: Dict[str, Any] = Depends(get_authenticated_officer),
    db: Session = Depends(get_db),
):
    """Fetch Field Officer-assigned NEW_USER requests for Admin review."""
    status_filter = (admin_status or "PENDING").upper().strip()
    if status_filter == "ALL":
        rows = db.execute(
            text("""
                SELECT oid, request_type, existing_employee_oid, emp_code, name, new_mobile,
                       site, field_officer_oid, field_officer_name, id_photo_url,
                       FO_status, Admin_status, created_at, designation_oid, designation
                FROM APP_ACCESS_REQUESTS
                WHERE request_type = 'NEW_USER'
                  AND FO_status = 'APPROVED'
                ORDER BY created_at DESC
            """)
        ).mappings().all()
    else:
        if status_filter not in ("PENDING", "APPROVED", "REJECTED"):
            raise HTTPException(status_code=400, detail="Invalid Admin_status filter.")
        rows = db.execute(
            text("""
                SELECT oid, request_type, existing_employee_oid, emp_code, name, new_mobile,
                       site, field_officer_oid, field_officer_name, id_photo_url,
                       FO_status, Admin_status, created_at, designation_oid, designation
                FROM APP_ACCESS_REQUESTS
                WHERE request_type = 'NEW_USER'
                  AND FO_status = 'APPROVED'
                  AND Admin_status = :admin_status
                ORDER BY created_at DESC
            """),
            {"admin_status": status_filter},
        ).mappings().all()

    return {
        "success": True,
        "requests": [_serialize_request(dict(r)) for r in rows],
    }


@router.post("/admin/guard-requests/{request_oid}/approve")
def admin_approve_guard_request(
    request_oid: int,
    officer: Dict[str, Any] = Depends(get_authenticated_officer),
    db: Session = Depends(get_db),
):
    """Approve an FO-assigned NEW_USER request, onboard employee without duplicates, and keep FO_status unchanged."""
    req = db.execute(
        text("""
            SELECT oid, request_type, existing_employee_oid, emp_code, name, new_mobile,
                   site, field_officer_oid, field_officer_name, id_photo_url,
                   FO_status, Admin_status, created_at, designation_oid, designation
            FROM APP_ACCESS_REQUESTS
            WHERE oid = :oid
            LIMIT 1
        """),
        {"oid": int(request_oid)},
    ).mappings().first()

    if not req:
        raise HTTPException(status_code=404, detail="Guard request not found.")
    if req["request_type"] != "NEW_USER" or req["FO_status"] != "APPROVED":
        raise HTTPException(status_code=400, detail="Request must complete Field Officer assignment before Admin approval.")
    if req["Admin_status"] != "PENDING":
        raise HTTPException(status_code=409, detail="Request has already been reviewed by Admin.")

    try:
        # Resolve site, branch, and company metadata from assigned site name
        site_meta = db.execute(
            text("""
                SELECT s.oid as site_oid, s.BRANCH as branch_oid,
                       COALESCE(b.COMPANY, 1) as company_oid
                FROM SITE s
                LEFT JOIN BRANCH b ON s.BRANCH = b.oid
                WHERE LOWER(TRIM(s.name)) = LOWER(TRIM(:site_name))
                LIMIT 1
            """),
            {"site_name": str(req["site"] or "")},
        ).mappings().first()

        site_oid = site_meta["site_oid"] if site_meta else None
        branch_oid = site_meta["branch_oid"] if site_meta else None
        company_oid = site_meta["company_oid"] if site_meta else 1

        # Prevent duplicate employee creation
        existing_emp = db.execute(
            text("""
                SELECT oid
                FROM EMPLOYEE
                WHERE (:eoid IS NOT NULL AND oid = :eoid)
                   OR (emp_code = :emp_code AND emp_code != '')
                   OR (mobile = :mobile AND mobile != '')
                LIMIT 1
            """),
            {
                "eoid": req["existing_employee_oid"],
                "emp_code": str(req["emp_code"] or "").strip(),
                "mobile": str(req["new_mobile"] or "").strip(),
            },
        ).mappings().first()

        employee_oid = None
        if existing_emp:
            employee_oid = int(existing_emp["oid"])
            db.execute(
                text("""
                    UPDATE EMPLOYEE
                    SET SITE = COALESCE(:site_oid, SITE),
                        BRANCH = COALESCE(:branch_oid, BRANCH),
                        DESIGNATION = COALESCE(:desig_oid, DESIGNATION),
                        active = 1
                    WHERE oid = :emp_oid
                """),
                {
                    "site_oid": site_oid,
                    "branch_oid": branch_oid,
                    "desig_oid": req["designation_oid"],
                    "emp_oid": employee_oid,
                },
            )
        else:
            ins = db.execute(
                text("""
                    INSERT INTO EMPLOYEE (
                        BRANCH, DESIGNATION, emp_code, name, mobile,
                        date_of_joining, active, app_registered,
                        officer_app_registered, patrol_app_registered,
                        SITE, COMPANY
                    ) VALUES (
                        :branch_oid, :desig_oid, :emp_code, :name, :mobile,
                        :doj, 1, 0,
                        0, 0,
                        :site_oid, :company_oid
                    )
                """),
                {
                    "branch_oid": branch_oid,
                    "desig_oid": req["designation_oid"],
                    "emp_code": str(req["emp_code"] or "").strip(),
                    "name": str(req["name"] or "").strip(),
                    "mobile": str(req["new_mobile"] or "").strip(),
                    "doj": date.today().strftime("%Y-%m-%d"),
                    "site_oid": site_oid,
                    "company_oid": company_oid,
                },
            )
            employee_oid = ins.lastrowid

        upd = db.execute(
            text("""
                UPDATE APP_ACCESS_REQUESTS
                SET Admin_status = 'APPROVED',
                    existing_employee_oid = COALESCE(existing_employee_oid, :emp_oid)
                WHERE oid = :request_oid
                  AND request_type = 'NEW_USER'
                  AND FO_status = 'APPROVED'
                  AND Admin_status = 'PENDING'
            """),
            {"emp_oid": employee_oid, "request_oid": int(request_oid)},
        )
        if upd.rowcount != 1:
            db.rollback()
            raise HTTPException(status_code=409, detail="Request already approved or modified.")

        db.commit()
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to approve guard request: {exc}")

    return {
        "success": True,
        "message": "Guard request approved and employee onboarding completed.",
        "employee_oid": employee_oid,
    }


@router.post("/admin/guard-requests/{request_oid}/reject")
def admin_reject_guard_request(
    request_oid: int,
    payload: Optional[AdminRejectPayload] = None,
    officer: Dict[str, Any] = Depends(get_authenticated_officer),
    db: Session = Depends(get_db),
):
    """Reject an FO-assigned NEW_USER request while preserving FO_status."""
    req = db.execute(
        text("SELECT oid, request_type, FO_status, Admin_status FROM APP_ACCESS_REQUESTS WHERE oid = :oid LIMIT 1"),
        {"oid": int(request_oid)},
    ).mappings().first()

    if not req:
        raise HTTPException(status_code=404, detail="Guard request not found.")
    if req["request_type"] != "NEW_USER" or req["FO_status"] != "APPROVED":
        raise HTTPException(status_code=400, detail="Request must complete Field Officer assignment before Admin review.")
    if req["Admin_status"] != "PENDING":
        raise HTTPException(status_code=409, detail="Request has already been reviewed by Admin.")

    try:
        upd = db.execute(
            text("""
                UPDATE APP_ACCESS_REQUESTS
                SET Admin_status = 'REJECTED'
                WHERE oid = :request_oid
                  AND request_type = 'NEW_USER'
                  AND FO_status = 'APPROVED'
                  AND Admin_status = 'PENDING'
            """),
            {"request_oid": int(request_oid)},
        )
        if upd.rowcount != 1:
            db.rollback()
            raise HTTPException(status_code=409, detail="Request already reviewed.")
        db.commit()
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to reject guard request: {exc}")

    if payload and payload.remarks:
        print(f"Admin rejected guard request {request_oid} with remarks: {payload.remarks}")

    return {
        "success": True,
        "message": "Guard request rejected.",
    }
