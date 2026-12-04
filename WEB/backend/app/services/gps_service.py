import math
from datetime import datetime, timedelta
from typing import List, Dict, Any, Optional
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database import SessionLocal, get_db_connection
from app.models.patrol_models import GPSLocationLog, SiteVisitSession, PlannedVisitSchedule

def haversine_distance_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371000.0  # Earth radius in meters
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)
    a = math.sin(delta_phi / 2.0)**2 + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0)**2
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return R * c

class GPSManager:
    # Connected WebSocket clients for Area Manager live view
    active_websockets = set()

    @classmethod
    def register_ws(cls, ws):
        cls.active_websockets.add(ws)

    @classmethod
    def unregister_ws(cls, ws):
        cls.active_websockets.discard(ws)

    @classmethod
    async def broadcast_location(cls, data: dict):
        disconnected = set()
        for ws in cls.active_websockets:
            try:
                await ws.send_json(data)
            except Exception:
                disconnected.add(ws)
        for ws in disconnected:
            cls.active_websockets.discard(ws)


def ingest_gps_locations_service(db: Session, employee_id: int, points: List[Dict[str, Any]], shift_id: Optional[int] = None) -> Dict[str, Any]:
    if not points:
        return {"success": True, "processed": 0, "message": "No points to process"}

    # Enforce Duty Punch-In: Only record GPS location logs in DB if officer is currently punched in for duty
    try:
        from app.services.attendance_service import get_today_status_logic
        att_res = get_today_status_logic(employee_id)
        att_rec = att_res.get("record") if att_res and att_res.get("success") else None
        is_punched_in = bool(att_rec and att_rec.get("check_in") and not att_rec.get("check_out"))

        if not is_punched_in:
            return {
                "success": True,
                "processed": 0,
                "punched_in": False,
                "message": "Officer is not currently punched in for duty. Location logging ignored."
            }
    except Exception as att_err:
        print("Warning checking duty status in ingest_gps_locations_service:", att_err)

    from geopy.distance import geodesic

    last_log = (
        db.query(GPSLocationLog)
        .filter(GPSLocationLog.employee_id == employee_id)
        .order_by(GPSLocationLog.recorded_at.desc())
        .first()
    )

    saved_logs = []
    for pt in points:
        lat = float(pt.get("latitude", 0.0))
        lon = float(pt.get("longitude", 0.0))
        accuracy = float(pt.get("accuracy", 0.0)) if pt.get("accuracy") is not None else None
        raw_speed = float(pt.get("speed", 0.0)) if pt.get("speed") is not None else 0.0
        speed = raw_speed if raw_speed > 0 else 0.0
        battery = float(pt.get("battery_level", 100.0)) if pt.get("battery_level") is not None else None
        is_mock = bool(pt.get("is_mock", False))
        
        rec_time_str = pt.get("recorded_at")
        rec_time = datetime.now()
        if rec_time_str:
            try:
                if "T" not in str(rec_time_str) and "+" not in str(rec_time_str) and "Z" not in str(rec_time_str):
                    rec_time = datetime.strptime(str(rec_time_str)[:19], "%Y-%m-%d %H:%M:%S")
                else:
                    parsed_dt = datetime.fromisoformat(str(rec_time_str).replace("Z", "+00:00"))
                    if parsed_dt.tzinfo is not None:
                        rec_time = parsed_dt.astimezone().replace(tzinfo=None)
                    else:
                        rec_time = parsed_dt
            except Exception as parse_err:
                print(f"Error parsing recorded_at '{rec_time_str}': {parse_err}")
                rec_time = datetime.now()

        # Adaptive filter: ignore extremely inaccurate GPS fixes (> 150m accuracy threshold)
        if accuracy is not None and accuracy > 150.0:
            continue

        # Stationary Check:
        # If the new ping is within < 15 meters of the officer's last recorded GPS point,
        # update/overwrite the last row's recorded_at and battery_level (do NOT insert a new row).
        if last_log:
            try:
                dist = geodesic((last_log.latitude, last_log.longitude), (lat, lon)).meters
                if dist < 15.0:
                    last_log.recorded_at = rec_time
                    if battery is not None:
                        last_log.battery_level = battery
                    continue
            except Exception as geo_err:
                print("Warning calculating geodetic distance in ingestion:", geo_err)

        log_entry = GPSLocationLog(
            employee_id=employee_id,
            shift_id=shift_id,
            latitude=lat,
            longitude=lon,
            accuracy=accuracy,
            speed=speed,
            battery_level=battery,
            recorded_at=rec_time
        )
        db.add(log_entry)
        saved_logs.append(log_entry)
        last_log = log_entry

    db.commit()

    # Process Site Visit Session Engine using recent points
    process_site_visit_engine(db, employee_id)

    # Return latest point summary for broadcasting
    latest_pt = points[-1] if points else {}
    return {
        "success": True,
        "processed": len(saved_logs),
        "employee_id": employee_id,
        "latest_location": {
            "latitude": latest_pt.get("latitude"),
            "longitude": latest_pt.get("longitude"),
            "recorded_at": latest_pt.get("recorded_at") or datetime.now().isoformat()
        }
    }


def process_site_visit_engine(db: Session, employee_id: int):
    """
    Site Visit Session Engine:
    Only updates active site visit sessions that were explicitly initiated by the officer via manual Check-In.
    Does NOT automatically create new site visit sessions from raw GPS/punch logs.
    """
    # Check open session for employee
    open_session = db.query(SiteVisitSession).filter(
        SiteVisitSession.employee_id == employee_id,
        SiteVisitSession.status == "IN_PROGRESS"
    ).order_by(SiteVisitSession.start_time.desc()).first()

    # Only process updates if the officer has manually initiated a Check-In session
    if not open_session:
        return

    today_start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    gps_logs = db.query(GPSLocationLog).filter(
        GPSLocationLog.employee_id == employee_id,
        GPSLocationLog.recorded_at >= today_start
    ).order_by(GPSLocationLog.recorded_at.asc()).all()

    for log in gps_logs:
        if log.recorded_at and open_session.start_time and log.recorded_at >= open_session.start_time:
            duration = (log.recorded_at - open_session.start_time).total_seconds() / 60.0
            open_session.duration_minutes = round(duration, 2)
            open_session.raw_points_count += 1
            open_session.exit_latitude = log.latitude
            open_session.exit_longitude = log.longitude

    db.commit()


def get_live_manager_gps_service(db: Session) -> List[Dict[str, Any]]:
    """
    Returns live location status of active Field Officers.
    """
    conn = get_db_connection()
    employees_dict = {}
    if conn:
        cursor = None
        try:
            cursor = conn.cursor(dictionary=True)
            cursor.execute("SELECT oid, name, emp_code FROM EMPLOYEE")
            rows = cursor.fetchall()
            for r in rows:
                employees_dict[r['oid']] = r
        except Exception as e:
            print(f"Error fetching employees: {e}")
        finally:
            if cursor:
                try: cursor.close()
                except Exception: pass
            try: conn.close()
            except Exception: pass

    # Fetch latest GPS point for each employee today
    today_start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    
    # Subquery / grouping for latest points
    latest_logs = (
        db.query(GPSLocationLog)
        .filter(GPSLocationLog.recorded_at >= today_start)
        .order_by(GPSLocationLog.recorded_at.desc())
        .all()
    )

    seen_employees = set()
    result = []

    for log in latest_logs:
        if log.employee_id in seen_employees:
            continue
        seen_employees.add(log.employee_id)

        emp_info = employees_dict.get(log.employee_id, {})
        emp_name = emp_info.get("name") or f"Officer #{log.employee_id}"
        emp_code = emp_info.get("emp_code") or str(log.employee_id)

        mins_ago = (datetime.now() - log.recorded_at).total_seconds() / 60.0

        if mins_ago > 30:
            status = "OFFLINE"
        elif log.speed and log.speed > 1.5:
            status = "MOVING"
        elif mins_ago < 10:
            status = "STAY"
        else:
            status = "IDLE"

        result.append({
            "employee_id": log.employee_id,
            "employee_name": emp_name,
            "employee_code": emp_code,
            "latitude": log.latitude,
            "longitude": log.longitude,
            "accuracy": log.accuracy,
            "speed": log.speed,
            "battery_level": log.battery_level,
            "is_mock": False,
            "recorded_at": log.recorded_at.isoformat(),
            "status": status,
            "mins_ago": round(mins_ago, 1)
        })

    return result


def ensure_track_history_config_table(db: Optional[Session] = None):
    sql = """
        CREATE TABLE IF NOT EXISTS FIELD_OFFICER_TRACK_HISTORY_CONFIG (
            oid BIGINT AUTO_INCREMENT PRIMARY KEY,
            employee_oid BIGINT NOT NULL,
            is_enabled TINYINT NOT NULL DEFAULT 1,
            effective_from DATETIME NOT NULL,
            effective_to DATETIME NULL DEFAULT NULL,
            updated_by VARCHAR(100) NULL DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_emp_config (employee_oid, effective_from, effective_to)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    """
    if db is not None:
        try:
            db.execute(text(sql))
            db.commit()
        except Exception as err:
            db.rollback()
            print(f"Warning creating FIELD_OFFICER_TRACK_HISTORY_CONFIG via SQLAlchemy: {err}")
    else:
        conn = get_db_connection()
        if conn:
            cursor = None
            try:
                cursor = conn.cursor()
                cursor.execute(sql)
                conn.commit()
            except Exception as err:
                print(f"Warning creating FIELD_OFFICER_TRACK_HISTORY_CONFIG via raw SQL: {err}")
            finally:
                if cursor:
                    try: cursor.close()
                    except Exception: pass
                try: conn.close()
                except Exception: pass


def get_track_history_service(db: Session, employee_id: int, date_str: str) -> Dict[str, Any]:
    ensure_track_history_config_table(db)

    try:
        target_date = datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        target_date = datetime.now()

    start_dt = target_date.replace(hour=0, minute=0, second=0, microsecond=0)
    end_dt = start_dt + timedelta(days=1)

    # 1. Fetch duty attendance periods for this officer overlapping target date
    duty_sql = text("""
        SELECT atl.oid, atl.in_time, atl.out_time
        FROM ATTENDANCE_TIME_LOG atl
        JOIN ATTENDANCE_CELL ac ON atl.ATTENDANCE_CELL = ac.oid
        WHERE ac.EMPLOYEE = :emp_id
          AND (
            (atl.in_time >= :start_dt AND atl.in_time < :end_dt)
            OR (atl.out_time >= :start_dt AND atl.out_time < :end_dt)
            OR (atl.in_time < :start_dt AND (atl.out_time IS NULL OR atl.out_time >= :start_dt))
          )
        ORDER BY atl.in_time ASC
    """)
    duty_periods = db.execute(duty_sql, {
        "emp_id": employee_id,
        "start_dt": start_dt,
        "end_dt": end_dt
    }).mappings().all()

    # Build duty windows
    raw_duty_windows = []
    if duty_periods:
        for dp in duty_periods:
            in_t = dp.get("in_time") or start_dt
            out_t = dp.get("out_time") or end_dt
            w_start = max(in_t, start_dt)
            w_end = min(out_t, end_dt)
            if w_start < w_end:
                raw_duty_windows.append((w_start, w_end))
    else:
        # Fallback to full day if no attendance log exists on that date
        raw_duty_windows.append((start_dt, end_dt))

    # 2. Fetch baseline EMPLOYEE setting and temporal track history config entries for this employee
    emp_flag_sql = text("SELECT COALESCE(track_history_enabled, 1) as track_history_enabled FROM EMPLOYEE WHERE oid = :emp_id")
    emp_flag_row = db.execute(emp_flag_sql, {"emp_id": employee_id}).mappings().first()
    default_emp_enabled = bool(int(emp_flag_row["track_history_enabled"])) if emp_flag_row and emp_flag_row.get("track_history_enabled") is not None else True

    cfg_sql = text("""
        SELECT is_enabled, effective_from, effective_to
        FROM FIELD_OFFICER_TRACK_HISTORY_CONFIG
        WHERE employee_oid = :emp_id
        ORDER BY effective_from ASC
    """)
    config_entries = db.execute(cfg_sql, {"emp_id": employee_id}).mappings().all()

    def is_enabled_at_timestamp(ts: datetime) -> bool:
        if not config_entries:
            return default_emp_enabled

        ts_clean = ts.replace(microsecond=0) if hasattr(ts, 'replace') else ts
        first_from = config_entries[0]["effective_from"].replace(microsecond=0) if hasattr(config_entries[0]["effective_from"], 'replace') else config_entries[0]["effective_from"]
        
        if ts_clean < first_from:
            return True

        for cfg in config_entries:
            ef_from = cfg["effective_from"].replace(microsecond=0) if hasattr(cfg["effective_from"], 'replace') else cfg["effective_from"]
            ef_to = cfg["effective_to"].replace(microsecond=0) if (cfg.get("effective_to") and hasattr(cfg["effective_to"], 'replace')) else cfg.get("effective_to")
            
            if ts_clean >= ef_from:
                if ef_to is None or ts_clean < ef_to:
                    return int(cfg["is_enabled"]) == 1
        return int(config_entries[-1]["is_enabled"]) == 1

    # 3. Intersect duty windows with enabled configuration intervals
    active_enabled_windows = []
    for (d_start, d_end) in raw_duty_windows:
        boundaries = {d_start, d_end}
        for cfg in config_entries:
            ef_from = cfg.get("effective_from")
            ef_to = cfg.get("effective_to")
            if ef_from and d_start <= ef_from <= d_end:
                boundaries.add(ef_from)
            if ef_to and d_start <= ef_to <= d_end:
                boundaries.add(ef_to)

        sorted_boundaries = sorted(list(boundaries))
        for idx in range(len(sorted_boundaries) - 1):
            s_start = sorted_boundaries[idx]
            s_end = sorted_boundaries[idx + 1]
            mid_ts = s_start + (s_end - s_start) / 2
            if is_enabled_at_timestamp(mid_ts):
                active_enabled_windows.append((s_start, s_end))

    # 4. Fetch raw GPS logs for the day
    logs = db.query(GPSLocationLog).filter(
        GPSLocationLog.employee_id == employee_id,
        GPSLocationLog.recorded_at >= start_dt,
        GPSLocationLog.recorded_at < end_dt
    ).order_by(GPSLocationLog.recorded_at.asc()).all()

    # 5. Extract waypoints per enabled window into distinct route_segments
    route_segments = []
    all_waypoints = []
    grand_total_distance = 0.0
    segment_counter = 1

    for (w_start, w_end) in active_enabled_windows:
        seg_logs = [l for l in logs if w_start <= l.recorded_at <= w_end]
        if not seg_logs:
            continue

        seg_points = []
        seg_distance = 0.0

        for i, log in enumerate(seg_logs):
            if i > 0:
                prev = seg_logs[i - 1]
                dist = haversine_distance_meters(prev.latitude, prev.longitude, log.latitude, log.longitude)
                time_diff = (log.recorded_at - prev.recorded_at).total_seconds()
                if time_diff > 0:
                    speed_kmh = (dist / time_diff) * 3.6
                    if speed_kmh < 150:
                        seg_distance += dist
                else:
                    seg_distance += dist

            pt_dict = {
                "id": log.id,
                "segment_id": segment_counter,
                "latitude": log.latitude,
                "longitude": log.longitude,
                "accuracy": log.accuracy,
                "speed": log.speed,
                "battery_level": log.battery_level,
                "recorded_at": log.recorded_at.isoformat()
            }
            seg_points.append(pt_dict)
            all_waypoints.append(pt_dict)

        grand_total_distance += seg_distance

        route_segments.append({
            "segment_id": segment_counter,
            "start_time": seg_points[0]["recorded_at"],
            "end_time": seg_points[-1]["recorded_at"],
            "total_distance_km": round(seg_distance / 1000.0, 2),
            "total_points": len(seg_points),
            "waypoints": seg_points
        })

        segment_counter += 1

    # Fetch site visit sessions
    visits = db.query(SiteVisitSession).filter(
        SiteVisitSession.employee_id == employee_id,
        SiteVisitSession.start_time >= start_dt,
        SiteVisitSession.start_time < end_dt
    ).order_by(SiteVisitSession.start_time.asc()).all()

    visit_sessions = []
    for v in visits:
        visit_sessions.append({
            "id": v.id,
            "site_id": v.site_id,
            "site_name": v.site_name,
            "start_time": v.start_time.isoformat(),
            "end_time": v.end_time.isoformat() if v.end_time else None,
            "duration_minutes": v.duration_minutes,
            "status": v.status,
            "points_count": v.raw_points_count
        })

    return {
        "success": True,
        "employee_id": employee_id,
        "date": start_dt.strftime("%Y-%m-%d"),
        "total_distance_km": round(grand_total_distance / 1000.0, 2),
        "total_points": len(all_waypoints),
        "route_segments": route_segments,
        "points": all_waypoints,
        "waypoints": all_waypoints,
        "site_visit_sessions": visit_sessions
    }


def get_planned_vs_actual_visits_service(db: Session, date_str: Optional[str] = None, employee_id: Optional[int] = None) -> List[Dict[str, Any]]:
    try:
        target_date = datetime.strptime(date_str, "%Y-%m-%d") if date_str else datetime.now()
    except ValueError:
        target_date = datetime.now()

    start_dt = target_date.replace(hour=0, minute=0, second=0, microsecond=0)
    end_dt = start_dt + timedelta(days=1)
    planned_month_str = target_date.strftime("%B")  # e.g., "August"
    planned_year = target_date.year

    planned_schedules = []

    # 1. Primary Source of Truth: Query existing FIELD_OFFICER_ASSIGNED_VISITS and FIELD_OFFICER_VISIT_FREQUENCY
    conn = get_db_connection()
    if conn:
        cursor = None
        try:
            cursor = conn.cursor(dictionary=True)
            target_date_str = target_date.strftime("%Y-%m-%d")
            where_clauses = [
                "UPPER(av.status) IN ('PUBLISHED', 'COMPLETED')",
                "(av.planning_year = %s OR (%s BETWEEN av.week_start_date AND av.week_end_date))"
            ]
            params = [planned_year, target_date_str]

            if employee_id:
                where_clauses.append("av.employee_oid = %s")
                params.append(employee_id)

            sql = f"""
                SELECT 
                    av.oid as plan_id,
                    av.employee_oid as employee_id,
                    vf.site_oid as site_id,
                    s.name as site_name,
                    vf.visit_frequency as required_frequency
                FROM FIELD_OFFICER_ASSIGNED_VISITS av
                JOIN FIELD_OFFICER_VISIT_FREQUENCY vf ON av.oid = vf.plan_oid
                LEFT JOIN SITE s ON vf.site_oid = s.oid
                WHERE {" AND ".join(where_clauses)}
            """
            cursor.execute(sql, tuple(params))
            rows = cursor.fetchall()
            for r in rows:
                planned_schedules.append({
                    "schedule_id": r["plan_id"],
                    "employee_id": r["employee_id"],
                    "site_id": r["site_id"],
                    "custom_visit_id": None,
                    "site_name": r["site_name"] or f"Site #{r['site_id']}",
                    "planned_date": target_date.strftime("%Y-%m-%d"),
                    "required_frequency": int(r["required_frequency"] or 1),
                    "min_duration_minutes": 15,
                    "is_custom": False
                })

            # Also query custom visits from FIELD_OFFICER_NEW_CLIENT_VISITS
            sql_custom = f"""
                SELECT 
                    av.oid as plan_id,
                    av.employee_oid as employee_id,
                    ncv.oid as custom_visit_id,
                    ncv.site_name as site_name,
                    ncv.client_name as client_name,
                    ncv.latitude as latitude,
                    ncv.longitude as longitude,
                    ncv.visit_frequency as required_frequency
                FROM FIELD_OFFICER_ASSIGNED_VISITS av
                JOIN FIELD_OFFICER_NEW_CLIENT_VISITS ncv ON av.oid = ncv.plan_oid
                WHERE {" AND ".join(where_clauses)}
            """
            cursor.execute(sql_custom, tuple(params))
            for r in cursor.fetchall():
                lat_v = float(r["latitude"]) if r.get("latitude") is not None else None
                lon_v = float(r["longitude"]) if r.get("longitude") is not None else None
                planned_schedules.append({
                    "schedule_id": r["plan_id"],
                    "employee_id": r["employee_id"],
                    "site_id": None,
                    "custom_visit_id": r["custom_visit_id"],
                    "site_name": r["site_name"] or f"Custom Visit #{r['custom_visit_id']}",
                    "client_name": r.get("client_name") or "Custom Client",
                    "latitude": lat_v,
                    "longitude": lon_v,
                    "radius": 100,
                    "planned_date": target_date.strftime("%Y-%m-%d"),
                    "required_frequency": int(r["required_frequency"] or 1),
                    "min_duration_minutes": 15,
                    "is_custom": True
                })
        except Exception as err:
            print(f"Error querying FIELD_OFFICER_ASSIGNED_VISITS: {err}")
        finally:
            if cursor:
                try: cursor.close()
                except Exception: pass
            try: conn.close()
            except Exception: pass

    # Fallback to PlannedVisitSchedule ORM table if no rows in primary tables
    if not planned_schedules:
        query_p = db.query(PlannedVisitSchedule).filter(
            PlannedVisitSchedule.planned_date >= start_dt,
            PlannedVisitSchedule.planned_date < end_dt
        )
        if employee_id:
            query_p = query_p.filter(PlannedVisitSchedule.employee_id == employee_id)
        for p in query_p.all():
            planned_schedules.append({
                "schedule_id": p.id,
                "employee_id": p.employee_id,
                "site_id": p.site_id,
                "custom_visit_id": None,
                "site_name": p.site_name or f"Site #{p.site_id}",
                "planned_date": p.planned_date.strftime("%Y-%m-%d"),
                "required_frequency": p.required_frequency,
                "min_duration_minutes": p.min_duration_minutes,
                "is_custom": False
            })

    # Fetch actual completed SiteVisitSession records for today
    query_v = db.query(SiteVisitSession).filter(
        SiteVisitSession.start_time >= start_dt,
        SiteVisitSession.start_time < end_dt
    )
    if employee_id:
        query_v = query_v.filter(SiteVisitSession.employee_id == employee_id)

    actual_visits = query_v.all()

    actual_map = {}
    for v in actual_visits:
        if v.custom_visit_id:
            key = (v.employee_id, f"c-{v.custom_visit_id}")
        else:
            key = (v.employee_id, v.site_id)
        if key not in actual_map:
            actual_map[key] = []
        actual_map[key].append(v)

    report = []
    for plan in planned_schedules:
        if plan.get("is_custom"):
            key = (plan["employee_id"], f"c-{plan['custom_visit_id']}")
        else:
            key = (plan["employee_id"], plan["site_id"])

        visits_for_site = actual_map.get(key, [])
        completed_count = len([v for v in visits_for_site if v.duration_minutes >= plan["min_duration_minutes"]])

        status = "COMPLETED" if completed_count >= plan["required_frequency"] else ("PARTIAL" if completed_count > 0 else "MISSED")

        report.append({
            "schedule_id": plan["schedule_id"],
            "employee_id": plan["employee_id"],
            "site_id": plan["site_id"],
            "custom_visit_id": plan.get("custom_visit_id"),
            "site_name": plan["site_name"],
            "client_name": plan.get("client_name"),
            "is_custom": plan.get("is_custom", False),
            "planned_date": plan["planned_date"],
            "required_frequency": plan["required_frequency"],
            "actual_visits_completed": completed_count,
            "total_visits_detected": len(visits_for_site),
            "status": status
        })

    return report


def get_active_site_visit_session_service(db: Session, employee_id: int) -> Optional[Dict[str, Any]]:
    sessions = (
        db.query(SiteVisitSession)
        .filter(
            SiteVisitSession.employee_id == employee_id,
            SiteVisitSession.status == "IN_PROGRESS"
        )
        .order_by(SiteVisitSession.start_time.desc())
        .all()
    )
    if not sessions:
        return None

    now = datetime.now()

    # Verify if officer is currently punched in for duty attendance today
    is_punched_in = False
    try:
        from app.services.attendance_service import get_today_status_logic
        att_res = get_today_status_logic(employee_id)
        att_rec = att_res.get("record") if att_res and att_res.get("success") else None
        is_punched_in = bool(att_rec and att_rec.get("check_in") and not att_rec.get("check_out"))
    except Exception as att_err:
        print("Warning checking duty attendance for site session:", att_err)
        is_punched_in = True  # Fallback to true if check fails to avoid blocking

    # If officer is NOT punched in today, auto-close all open site visit sessions
    if not is_punched_in:
        for s in sessions:
            s.status = "COMPLETED"
            s.end_time = now
            duration = (now - s.start_time).total_seconds() / 60.0
            s.duration_minutes = round(duration, 2)
        db.commit()
        return None

    active_session = None

    for i, s in enumerate(sessions):
        duration = (now - s.start_time).total_seconds() / 60.0
        # Auto-close sessions older than 4 hours (240 mins) or duplicate secondary open sessions
        if duration > 240 or i > 0:
            s.status = "COMPLETED"
            s.end_time = now
            s.duration_minutes = round(duration, 2)
        elif not active_session:
            active_session = s

    db.commit()

    if not active_session:
        return None

    duration = (now - active_session.start_time).total_seconds() / 60.0
    return {
        "id": active_session.id,
        "employee_id": active_session.employee_id,
        "site_id": active_session.site_id,
        "custom_visit_id": active_session.custom_visit_id,
        "site_name": active_session.site_name,
        "start_time": active_session.start_time.isoformat(),
        "status": active_session.status,
        "duration_minutes": round(duration, 1),
        "entry_latitude": active_session.entry_latitude,
        "entry_longitude": active_session.entry_longitude
    }


def manual_site_check_in_service(
    db: Session,
    employee_id: int,
    site_id: Optional[int] = None,
    custom_visit_id: Optional[int] = None,
    site_name: Optional[str] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None
) -> Dict[str, Any]:
    # 1. Enforce duty attendance punch-in requirement
    try:
        from app.services.attendance_service import get_today_status_logic
        att_res = get_today_status_logic(employee_id)
        att_rec = att_res.get("record") if att_res and att_res.get("success") else None
        is_punched_in = bool(att_rec and att_rec.get("check_in") and not att_rec.get("check_out"))
        if not is_punched_in:
            return {
                "success": False,
                "attendance_required": True,
                "message": "Punch-In Required: You must punch in for duty attendance before starting or checking in to a site visit."
            }
    except Exception as att_err:
        print("Warning checking duty attendance on check-in:", att_err)

    # 2. Check if officer has any active IN_PROGRESS session
    open_session = (
        db.query(SiteVisitSession)
        .filter(
            SiteVisitSession.employee_id == employee_id,
            SiteVisitSession.status == "IN_PROGRESS"
        )
        .first()
    )

    if open_session:
        is_same = False
        if custom_visit_id and open_session.custom_visit_id == custom_visit_id:
            is_same = True
        elif site_id and open_session.site_id == site_id:
            is_same = True

        if is_same:
            return {
                "success": True,
                "message": "Already checked in at this site",
                "session": {
                    "id": open_session.id,
                    "site_id": open_session.site_id,
                    "custom_visit_id": open_session.custom_visit_id,
                    "site_name": open_session.site_name,
                    "start_time": open_session.start_time.isoformat(),
                    "status": open_session.status
                }
            }
        else:
            return {
                "success": False,
                "has_active_session": True,
                "active_session": {
                    "id": open_session.id,
                    "site_id": open_session.site_id,
                    "custom_visit_id": open_session.custom_visit_id,
                    "site_name": open_session.site_name,
                    "start_time": open_session.start_time.isoformat()
                },
                "message": f"Active visit session detected at '{open_session.site_name}'. Please check out of previous visit first."
            }

    # Retrieve site / custom visit name if not provided
    if custom_visit_id and not site_name:
        conn = get_db_connection()
        if conn:
            cursor = None
            try:
                cursor = conn.cursor(dictionary=True)
                cursor.execute("SELECT site_name FROM FIELD_OFFICER_NEW_CLIENT_VISITS WHERE oid = %s", (custom_visit_id,))
                row = cursor.fetchone()
                if row and row.get("site_name"):
                    site_name = row["site_name"]
            except Exception:
                pass
            finally:
                if cursor:
                    try: cursor.close()
                    except Exception: pass
                try: conn.close()
                except Exception: pass
    elif not site_name and site_id:
        conn = get_db_connection()
        if conn:
            cursor = None
            try:
                cursor = conn.cursor(dictionary=True)
                cursor.execute("SELECT name FROM SITE WHERE oid = %s", (site_id,))
                row = cursor.fetchone()
                if row and row.get("name"):
                    site_name = row["name"]
            except Exception:
                pass
            finally:
                if cursor:
                    try: cursor.close()
                    except Exception: pass
                try: conn.close()
                except Exception: pass

    new_session = SiteVisitSession(
        employee_id=employee_id,
        site_id=site_id,
        custom_visit_id=custom_visit_id,
        site_name=site_name or (f"Custom Visit #{custom_visit_id}" if custom_visit_id else f"Site #{site_id}"),
        start_time=datetime.now(),
        status="IN_PROGRESS",
        raw_points_count=1,
        entry_latitude=latitude or 0.0,
        entry_longitude=longitude or 0.0
    )
    db.add(new_session)
    db.commit()
    db.refresh(new_session)

    # Sync check-in time into report tables if report already exists for today
    try:
        from app.database import get_db_connection
        raw_conn = get_db_connection()
        if raw_conn:
            c = None
            try:
                c = raw_conn.cursor()
                today_str = new_session.start_time.strftime("%Y-%m-%d")
                checkin_formatted = new_session.start_time.strftime("%H:%M")
                if custom_visit_id:
                    c.execute("""
                        UPDATE FIELD_OFFICER_DAY_VISIT_REPORTS
                        SET `check-in_time` = %s
                        WHERE custom_visit_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    c.execute("""
                        UPDATE FIELD_OFFICER_NIGHT_VISIT_REPORTS
                        SET `check-in_time` = %s
                        WHERE custom_visit_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    c.execute("""
                        UPDATE FIELD_OFFICER_GENERAL_VISIT_REPORTS
                        SET `check-in_time` = %s, start_time = %s
                        WHERE custom_visit_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkin_formatted, custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                elif site_id:
                    c.execute("""
                        UPDATE FIELD_OFFICER_DAY_VISIT_REPORTS
                        SET `check-in_time` = %s
                        WHERE site_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    c.execute("""
                        UPDATE FIELD_OFFICER_NIGHT_VISIT_REPORTS
                        SET `check-in_time` = %s
                        WHERE site_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    c.execute("""
                        UPDATE FIELD_OFFICER_GENERAL_VISIT_REPORTS
                        SET `check-in_time` = %s, start_time = %s
                        WHERE site_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkin_formatted, site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                raw_conn.commit()
            finally:
                if c:
                    try: c.close()
                    except Exception: pass
                try: raw_conn.close()
                except Exception: pass
    except Exception as db_sync_err:
        print(f"Error updating report check-in time during checkin: {db_sync_err}")

    return {
        "success": True,
        "message": f"Checked in successfully at {new_session.site_name}",
        "session": {
            "id": new_session.id,
            "site_id": new_session.site_id,
            "custom_visit_id": new_session.custom_visit_id,
            "site_name": new_session.site_name,
            "start_time": new_session.start_time.isoformat(),
            "status": new_session.status
        }
    }


def manual_site_check_out_service(
    db: Session,
    employee_id: int,
    site_id: Optional[int] = None,
    custom_visit_id: Optional[int] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    visit_type: Optional[str] = None
) -> Dict[str, Any]:
    query = db.query(SiteVisitSession).filter(
        SiteVisitSession.employee_id == employee_id,
        SiteVisitSession.status == "IN_PROGRESS"
    )
    if custom_visit_id:
        query = query.filter(SiteVisitSession.custom_visit_id == custom_visit_id)
    elif site_id:
        query = query.filter(SiteVisitSession.site_id == site_id)

    open_session = query.order_by(SiteVisitSession.start_time.desc()).first()

    if not open_session:
        # Check if a session was already completed recently (e.g. via tour completion or previous checkout)
        recent_session_query = db.query(SiteVisitSession).filter(
            SiteVisitSession.employee_id == employee_id
        )
        if custom_visit_id:
            recent_session_query = recent_session_query.filter(SiteVisitSession.custom_visit_id == custom_visit_id)
        elif site_id:
            recent_session_query = recent_session_query.filter(SiteVisitSession.site_id == site_id)

        recent_session = recent_session_query.order_by(SiteVisitSession.end_time.desc(), SiteVisitSession.id.desc()).first()
        if recent_session and recent_session.status == "COMPLETED":
            return {
                "success": True,
                "message": "Site visit already checked out",
                "already_completed": True,
                "session": {
                    "id": recent_session.id,
                    "site_id": recent_session.site_id,
                    "custom_visit_id": recent_session.custom_visit_id,
                    "site_name": recent_session.site_name,
                    "start_time": recent_session.start_time.isoformat() if recent_session.start_time else None,
                    "end_time": recent_session.end_time.isoformat() if recent_session.end_time else None,
                    "status": recent_session.status
                }
            }
        return {"success": False, "message": "No active site visit session found to check out"}

    # Restrict ending site visit session if a tour is in progress
    try:
        from sqlalchemy import text
        target_site_id = site_id or open_session.site_id
        target_cv_id = custom_visit_id or open_session.custom_visit_id
        tour_check = db.execute(
            text("""
                SELECT tv.oid, t.tour_title 
                FROM FIELD_OFFICER_TOUR_VISITS tv
                JOIN FIELD_OFFICER_TOURS t ON tv.tour_oid = t.oid
                WHERE tv.officer_oid = :ooid AND tv.status = 'IN_PROGRESS'
                AND (:sid IS NULL OR tv.site_oid = :sid)
                AND (:cvid IS NULL OR tv.custom_visit_oid = :cvid)
                ORDER BY tv.oid DESC LIMIT 1
            """),
            {"ooid": employee_id, "sid": target_site_id, "cvid": target_cv_id}
        ).fetchone()
        if tour_check:
            tour_title = tour_check[1] or "Patrolling Tour"
            return {
                "success": False,
                "message": f"Tour '{tour_title}' is currently in progress. You must complete or check out from the tour before ending this visit session.",
                "tour_ongoing": True,
                "tour_title": tour_title
            }
    except Exception as tour_err:
        print(f"Warning checking active tour on site checkout: {tour_err}")

    now = datetime.now()
    duration = (now - open_session.start_time).total_seconds() / 60.0
    open_session.end_time = now
    open_session.duration_minutes = round(duration, 2)
    open_session.status = "COMPLETED"
    if latitude: open_session.exit_latitude = latitude
    if longitude: open_session.exit_longitude = longitude

    db.commit()

    # Also automatically sync both check-in and check-out timestamps into the submitted visit report in MySQL
    try:
        from app.database import get_db_connection
        raw_conn = get_db_connection()
        if raw_conn:
            c = None
            try:
                c = raw_conn.cursor()
                today_str = now.strftime("%Y-%m-%d")
                checkout_formatted = now.strftime("%H:%M")
                checkin_formatted = open_session.start_time.strftime("%H:%M") if open_session.start_time else None
                
                if open_session.custom_visit_id:
                    c.execute("""
                        UPDATE FIELD_OFFICER_DAY_VISIT_REPORTS
                        SET `check-in_time` = COALESCE(NULLIF(`check-in_time`, ''), %s),
                            `check-out_time` = %s
                        WHERE custom_visit_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkout_formatted, open_session.custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    
                    c.execute("""
                        UPDATE FIELD_OFFICER_NIGHT_VISIT_REPORTS
                        SET `check-in_time` = COALESCE(NULLIF(`check-in_time`, ''), %s),
                            `check-out_time` = %s
                        WHERE custom_visit_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkout_formatted, open_session.custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    
                    c.execute("""
                        UPDATE FIELD_OFFICER_GENERAL_VISIT_REPORTS
                        SET `check-in_time` = COALESCE(NULLIF(`check-in_time`, ''), %s),
                            `check-out_time` = %s,
                            start_time = COALESCE(NULLIF(start_time, ''), %s),
                            end_time = %s
                        WHERE custom_visit_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkout_formatted, checkin_formatted, checkout_formatted, open_session.custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    c.execute("""
                        UPDATE FIELD_OFFICER_PATROL_TOUR_REPORTS
                        SET `check-in_time` = COALESCE(NULLIF(`check-in_time`, ''), %s),
                            `check-out_time` = %s
                        WHERE custom_visit_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkout_formatted, open_session.custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                elif open_session.site_id:
                    c.execute("""
                        UPDATE FIELD_OFFICER_DAY_VISIT_REPORTS
                        SET `check-in_time` = COALESCE(NULLIF(`check-in_time`, ''), %s),
                            `check-out_time` = %s
                        WHERE site_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkout_formatted, open_session.site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    
                    c.execute("""
                        UPDATE FIELD_OFFICER_NIGHT_VISIT_REPORTS
                        SET `check-in_time` = COALESCE(NULLIF(`check-in_time`, ''), %s),
                            `check-out_time` = %s
                        WHERE site_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkout_formatted, open_session.site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    
                    c.execute("""
                        UPDATE FIELD_OFFICER_GENERAL_VISIT_REPORTS
                        SET `check-in_time` = COALESCE(NULLIF(`check-in_time`, ''), %s),
                            `check-out_time` = %s,
                            start_time = COALESCE(NULLIF(start_time, ''), %s),
                            end_time = %s
                        WHERE site_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkout_formatted, checkin_formatted, checkout_formatted, open_session.site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                    c.execute("""
                        UPDATE FIELD_OFFICER_PATROL_TOUR_REPORTS
                        SET `check-in_time` = COALESCE(NULLIF(`check-in_time`, ''), %s),
                            `check-out_time` = %s
                        WHERE site_id = %s 
                          AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                          AND (visit_date = %s OR created_on LIKE %s)
                    """, (checkin_formatted, checkout_formatted, open_session.site_id, employee_id, employee_id, today_str, f"{today_str}%"))

                # Option 3: If no report form was filled, auto-create a completed visit report in FIELD_OFFICER_DAY_VISIT_REPORTS
                # so the planned visit is immediately marked complete and appears in Completed Visits
                has_existing_report = False
                if open_session.custom_visit_id:
                    try:
                        c.execute("""
                            SELECT 1 FROM FIELD_OFFICER_DAY_VISIT_REPORTS 
                            WHERE custom_visit_id = %s 
                              AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                              AND (visit_date = %s OR created_on LIKE %s)
                            LIMIT 1
                        """, (open_session.custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                        has_existing_report = bool(c.fetchone())
                    except Exception:
                        has_existing_report = False

                    if not has_existing_report:
                        try:
                            c.execute("""
                                SELECT 1 FROM FIELD_OFFICER_NIGHT_VISIT_REPORTS 
                                WHERE custom_visit_id = %s 
                                  AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                                  AND (visit_date = %s OR created_on LIKE %s)
                                LIMIT 1
                            """, (open_session.custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                            has_existing_report = bool(c.fetchone())
                        except Exception:
                            pass

                    if not has_existing_report:
                        try:
                            c.execute("""
                                SELECT 1 FROM FIELD_OFFICER_GENERAL_VISIT_REPORTS 
                                WHERE custom_visit_id = %s 
                                  AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                                  AND (visit_date = %s OR created_on LIKE %s)
                                LIMIT 1
                            """, (open_session.custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                            has_existing_report = bool(c.fetchone())
                        except Exception:
                            pass

                    if not has_existing_report:
                        try:
                            c.execute("""
                                SELECT 1 FROM FIELD_OFFICER_PATROL_TOUR_REPORTS 
                                WHERE custom_visit_id = %s 
                                  AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                                  AND (visit_date = %s OR created_on LIKE %s)
                                LIMIT 1
                            """, (open_session.custom_visit_id, employee_id, employee_id, today_str, f"{today_str}%"))
                            has_existing_report = bool(c.fetchone())
                        except Exception:
                            pass
                elif open_session.site_id:
                    try:
                        c.execute("""
                            SELECT 1 FROM FIELD_OFFICER_DAY_VISIT_REPORTS 
                            WHERE site_id = %s 
                              AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                              AND (visit_date = %s OR created_on LIKE %s)
                            LIMIT 1
                        """, (open_session.site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                        has_existing_report = bool(c.fetchone())
                    except Exception:
                        has_existing_report = False

                    if not has_existing_report:
                        try:
                            c.execute("""
                                SELECT 1 FROM FIELD_OFFICER_NIGHT_VISIT_REPORTS 
                                WHERE site_id = %s 
                                  AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                                  AND (visit_date = %s OR created_on LIKE %s)
                                LIMIT 1
                            """, (open_session.site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                            has_existing_report = bool(c.fetchone())
                        except Exception:
                            pass

                    if not has_existing_report:
                        try:
                            c.execute("""
                                SELECT 1 FROM FIELD_OFFICER_GENERAL_VISIT_REPORTS 
                                WHERE site_id = %s 
                                  AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                                  AND (visit_date = %s OR created_on LIKE %s)
                                LIMIT 1
                            """, (open_session.site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                            has_existing_report = bool(c.fetchone())
                        except Exception:
                            pass

                    if not has_existing_report:
                        try:
                            c.execute("""
                                SELECT 1 FROM FIELD_OFFICER_PATROL_TOUR_REPORTS 
                                WHERE site_id = %s 
                                  AND (employee_oid = %s OR employee_oid = (SELECT emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1))
                                  AND (visit_date = %s OR created_on LIKE %s)
                                LIMIT 1
                            """, (open_session.site_id, employee_id, employee_id, today_str, f"{today_str}%"))
                            has_existing_report = bool(c.fetchone())
                        except Exception:
                            pass

                if not has_existing_report:
                    import json
                    vt_norm = (visit_type or "").strip().upper()
                    if vt_norm in ("GENERAL", "GENERAL_VISIT", "GENERAL AUDIT"):
                        target_kind = "GENERAL"
                        target_table = "FIELD_OFFICER_GENERAL_VISIT_REPORTS"
                        code_prefix = "OGV"
                    elif vt_norm in ("NIGHT", "NIGHT_VISIT", "NIGHT ROUND"):
                        target_kind = "NIGHT"
                        target_table = "FIELD_OFFICER_NIGHT_VISIT_REPORTS"
                        code_prefix = "ONV"
                    elif vt_norm in ("TOUR", "PATROL_TOUR", "PATROLLING TOUR"):
                        target_kind = "TOUR"
                        target_table = "FIELD_OFFICER_PATROL_TOUR_REPORTS"
                        code_prefix = "PTR"
                    else:
                        target_kind = "DAY"
                        target_table = "FIELD_OFFICER_DAY_VISIT_REPORTS"
                        code_prefix = "ODV"

                    # 1. Next oid
                    c.execute(f"SELECT oid FROM {target_table} WHERE oid REGEXP '^[0-9]+$' ORDER BY CAST(oid AS UNSIGNED) DESC LIMIT 1")
                    max_r = c.fetchone()
                    if max_r:
                        max_val = max_r["oid"] if isinstance(max_r, dict) else max_r[0]
                        next_num = (int(max_val) + 1) if max_val else 109
                    else:
                        next_num = 109
                    new_oid = next_num if target_kind == "TOUR" else str(next_num)

                    # 2. Officer info
                    c.execute("SELECT name, emp_code FROM EMPLOYEE WHERE oid = %s LIMIT 1", (employee_id,))
                    emp_row = c.fetchone()
                    if emp_row:
                        emp_name = (emp_row["name"] if isinstance(emp_row, dict) else emp_row[0]) or f"Officer {employee_id}"
                    else:
                        emp_name = f"Officer {employee_id}"

                    # 3. Client / Site info
                    c_name = "Client"
                    s_name = open_session.site_name or "Site"
                    client_id = 1
                    site_id = open_session.site_id
                    custom_visit_id = open_session.custom_visit_id

                    if custom_visit_id:
                        c.execute("SELECT client_name, site_name FROM FIELD_OFFICER_NEW_CLIENT_VISITS WHERE oid = %s", (custom_visit_id,))
                        ncv_row = c.fetchone()
                        if ncv_row:
                            c_name = (ncv_row["client_name"] if isinstance(ncv_row, dict) else ncv_row[0]) or "Custom Client"
                            s_name = (ncv_row["site_name"] if isinstance(ncv_row, dict) else ncv_row[1]) or s_name
                        client_id = None
                        site_id = None
                    elif site_id:
                        c.execute("SELECT s.name as site_name, s.CLIENTT as client_id, cl.name as client_name FROM SITE s LEFT JOIN CLIENTT cl ON s.CLIENTT = cl.oid WHERE s.oid = %s", (site_id,))
                        s_row = c.fetchone()
                        if s_row:
                            s_name = (s_row["site_name"] if isinstance(s_row, dict) else s_row[0]) or s_name
                            client_id = (s_row["client_id"] if isinstance(s_row, dict) else s_row[1]) or 1
                            c_name = (s_row["client_name"] if isinstance(s_row, dict) else s_row[2]) or "Client"

                    # 4. Formulate report_id
                    date_fmt = now.strftime("%d/%m/%y")
                    visit_seq = 1
                    try:
                        c.execute(f"SHOW COLUMNS FROM {target_table} LIKE 'custom_visit_id'")
                        has_custom_col = bool(c.fetchone())
                    except Exception:
                        has_custom_col = False

                    try:
                        if custom_visit_id and has_custom_col:
                            c.execute(f"SELECT COUNT(*) as cnt FROM {target_table} WHERE custom_visit_id = %s", (custom_visit_id,))
                            cnt_r = c.fetchone()
                            if cnt_r:
                                cnt_v = cnt_r["cnt"] if isinstance(cnt_r, dict) else cnt_r[0]
                                if cnt_v: visit_seq = int(cnt_v) + 1
                        elif site_id:
                            c.execute(f"SELECT COUNT(*) as cnt FROM {target_table} WHERE site_id = %s", (site_id,))
                            cnt_r = c.fetchone()
                            if cnt_r:
                                cnt_v = cnt_r["cnt"] if isinstance(cnt_r, dict) else cnt_r[0]
                                if cnt_v: visit_seq = int(cnt_v) + 1
                    except Exception:
                        pass

                    seq_str = f"{visit_seq:02d}"
                    auto_report_id = f"{seq_str}-{c_name}-{s_name}-{code_prefix}-{date_fmt}"

                    hour = now.hour
                    shift = "Night" if (hour >= 20 or hour < 7) else "Day"

                    lat = open_session.exit_latitude or open_session.entry_latitude or ""
                    lng = open_session.exit_longitude or open_session.entry_longitude or ""
                    gps_str = f"{lat},{lng}" if (lat and lng) else ""
                    empty_json = json.dumps([])
                    overall_remarks = "Site visit completed via Check-In & Check-Out"
                    created_on_str = now.strftime("%Y-%m-%d %H:%M:%S")

                    if target_kind == "GENERAL":
                        if has_custom_col:
                            insert_sql = """
                                INSERT INTO FIELD_OFFICER_GENERAL_VISIT_REPORTS (
                                    oid, employee_oid, officer, report_id, client_id, client_name,
                                    site_id, custom_visit_id, site_name, person_visited, reason_of_visit,
                                    created_on, visit_date, remark, `check-in_time`, `check-out_time`,
                                    start_time, end_time, gps, photos, attachments
                                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            """
                            params = (
                                new_oid, str(employee_id), emp_name, auto_report_id, client_id, c_name,
                                site_id, custom_visit_id, s_name, "", "General Visit",
                                created_on_str, today_str, overall_remarks, checkin_formatted, checkout_formatted,
                                checkin_formatted, checkout_formatted, gps_str, empty_json, empty_json
                            )
                        else:
                            insert_sql = """
                                INSERT INTO FIELD_OFFICER_GENERAL_VISIT_REPORTS (
                                    oid, employee_oid, officer, report_id, client_id, client_name,
                                    site_id, site_name, person_visited, reason_of_visit,
                                    created_on, visit_date, remark, `check-in_time`, `check-out_time`,
                                    start_time, end_time, gps, photos, attachments
                                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            """
                            params = (
                                new_oid, str(employee_id), emp_name, auto_report_id, client_id, c_name,
                                site_id, s_name, "", "General Visit",
                                created_on_str, today_str, overall_remarks, checkin_formatted, checkout_formatted,
                                checkin_formatted, checkout_formatted, gps_str, empty_json, empty_json
                            )
                    elif target_kind == "TOUR":
                        if has_custom_col:
                            insert_sql = """
                                INSERT INTO FIELD_OFFICER_PATROL_TOUR_REPORTS (
                                    oid, employee_oid, report_id, unit, client_id, site_id, custom_visit_id,
                                    visit_date, visit_type, officer, `check-in_time`, `check-out_time`,
                                    gps, photos, checklist, overall_remarks, status, created_on
                                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            """
                            params = (
                                new_oid, str(employee_id), auto_report_id, s_name, client_id, site_id, custom_visit_id,
                                today_str, "Patrolling Tour", emp_name, checkin_formatted, checkout_formatted,
                                gps_str, empty_json, empty_json, overall_remarks, "Completed", created_on_str
                            )
                        else:
                            insert_sql = """
                                INSERT INTO FIELD_OFFICER_PATROL_TOUR_REPORTS (
                                    oid, employee_oid, report_id, unit, client_id, site_id,
                                    visit_date, visit_type, officer, `check-in_time`, `check-out_time`,
                                    gps, photos, checklist, overall_remarks, status, created_on
                                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            """
                            params = (
                                new_oid, str(employee_id), auto_report_id, s_name, client_id, site_id,
                                today_str, "Patrolling Tour", emp_name, checkin_formatted, checkout_formatted,
                                gps_str, empty_json, empty_json, overall_remarks, "Completed", created_on_str
                            )
                    else:
                        visit_type_label = "Night Visit" if target_kind == "NIGHT" else "Day Visit"
                        if has_custom_col:
                            insert_sql = f"""
                                INSERT INTO {target_table} (
                                    report_id, unit, client_id, site_id, custom_visit_id, visit_date,
                                    visit_type, officer, shift, `check-in_time`, `check-out_time`,
                                    gps, photos, guards, checklist, observations,
                                    suggestions, attachments, status, created_on,
                                    lecture_details, random_checking, overall_remarks, employee_oid, oid
                                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            """
                            params = (
                                auto_report_id, s_name, client_id, site_id, custom_visit_id, today_str,
                                visit_type_label, emp_name, shift, checkin_formatted, checkout_formatted,
                                gps_str, empty_json, empty_json, empty_json, empty_json,
                                "", empty_json, "Completed", created_on_str,
                                "", "", overall_remarks, str(employee_id), new_oid
                            )
                        else:
                            insert_sql = f"""
                                INSERT INTO {target_table} (
                                    report_id, unit, client_id, site_id, visit_date,
                                    visit_type, officer, shift, `check-in_time`, `check-out_time`,
                                    gps, photos, guards, checklist, observations,
                                    suggestions, attachments, status, created_on,
                                    lecture_details, random_checking, overall_remarks, employee_oid, oid
                                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                            """
                            params = (
                                auto_report_id, s_name, client_id, site_id, today_str,
                                visit_type_label, emp_name, shift, checkin_formatted, checkout_formatted,
                                gps_str, empty_json, empty_json, empty_json, empty_json,
                                "", empty_json, "Completed", created_on_str,
                                "", "", overall_remarks, str(employee_id), new_oid
                            )
                    c.execute(insert_sql, params)

                raw_conn.commit()
            finally:
                if c:
                    try: c.close()
                    except Exception: pass
                try: raw_conn.close()
                except Exception: pass
    except Exception as db_sync_err:
        print(f"Error updating report check-in/check-out time during checkout: {db_sync_err}")

    return {
        "success": True,
        "message": f"Checked out successfully from {open_session.site_name}",
        "session": {
            "id": open_session.id,
            "site_id": open_session.site_id,
            "custom_visit_id": open_session.custom_visit_id,
            "site_name": open_session.site_name,
            "start_time": open_session.start_time.isoformat(),
            "end_time": open_session.end_time.isoformat(),
            "duration_minutes": open_session.duration_minutes,
            "status": open_session.status
        }
    }


