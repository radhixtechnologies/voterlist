import express from 'express';
import { query, getDatabaseHealth, getCurrentDataVersion } from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { buildVoterScopeClause } from '../utils/scoping.js';

const router = express.Router();

// GET /api/stats/dashboard (Role-tailored dashboard stats from real DB queries)
router.get('/dashboard', authenticateToken, async (req, res) => {
  const user = req.user;

  try {
    if (user.role === 'SUPER_ADMIN') {
      const [
        totalVotersRow,
        activeVotersRow,
        inactiveVotersRow,
        importedVotersRow,
        totalAdminsRow,
        totalAssociatesRow,
        activeAssociatesRow,
        totalDistrictsRow,
        totalConstituenciesRow,
        totalPollingStationsRow,
        totalPartsRow,
        todayRegRow,
        monthRegRow,
        latestImport,
        failedImportRow,
        lastSync,
        pendingSyncJobsRow,
        pendingConflictsRow,
        dbHealth,
        currentDataVersion,
      ] = await Promise.all([
        query.get('SELECT COUNT(*) as c FROM voters'),
        query.get("SELECT COUNT(*) as c FROM voters WHERE status = 'ACTIVE'"),
        query.get("SELECT COUNT(*) as c FROM voters WHERE status != 'ACTIVE'"),
        query.get("SELECT COUNT(*) as c FROM voters WHERE source_type = 'IMPORT'"),
        query.get("SELECT COUNT(*) as c FROM users WHERE role = 'ADMIN'"),
        query.get("SELECT COUNT(*) as c FROM users WHERE role = 'ASSOCIATE_MEMBER'"),
        query.get("SELECT COUNT(*) as c FROM users WHERE role = 'ASSOCIATE_MEMBER' AND status = 'ACTIVE'"),
        query.get('SELECT COUNT(*) as c FROM districts'),
        query.get('SELECT COUNT(*) as c FROM constituencies'),
        query.get('SELECT COUNT(*) as c FROM polling_stations'),
        query.get('SELECT COUNT(*) as c FROM polling_parts'),
        query.get("SELECT COUNT(*) as c FROM voters WHERE date(created_at) = date('now')"),
        query.get("SELECT COUNT(*) as c FROM voters WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')"),
        query.get("SELECT id, original_filename, status, inserted_rows, updated_rows, invalid_rows, completed_at, created_at FROM import_jobs WHERE status IN ('COMPLETED', 'COMPLETED_WITH_ERRORS') ORDER BY created_at DESC LIMIT 1"),
        query.get('SELECT COALESCE(SUM(invalid_rows), 0) as total FROM import_jobs'),
        query.get("SELECT id, sync_uuid, device_id, direction, status, records_sent, records_applied, completed_at, created_at FROM sync_logs WHERE status IN ('SUCCESS', 'PARTIAL') ORDER BY created_at DESC LIMIT 1"),
        query.get("SELECT COUNT(*) as c FROM sync_logs WHERE status IN ('STARTED', 'RETRYING', 'FAILED')"),
        query.get("SELECT COUNT(*) as c FROM sync_conflicts WHERE resolution_status = 'PENDING'"),
        getDatabaseHealth(),
        getCurrentDataVersion(),
      ]);

      const [
        trendData,
        districtDistribution,
        boothDistribution,
        wardBreakdown,
        statusBreakdown,
        monthlyImportHistory,
        qualityErrorsBreakdown,
        missingMobileCountRow,
        missingEpicCountRow,
        recentVoters,
        recentAssociates,
        recentActivity,
      ] = await Promise.all([
        query.all(`
          SELECT date(created_at) as date, COUNT(*) as count
          FROM voters
          WHERE created_at >= date('now', '-14 days')
          GROUP BY date(created_at)
          ORDER BY date ASC
        `),
        query.all(`
          SELECT COALESCE(NULLIF(TRIM(district), ''), 'Unassigned') as district, COUNT(*) as count
          FROM voters
          GROUP BY COALESCE(NULLIF(TRIM(district), ''), 'Unassigned')
          ORDER BY count DESC
          LIMIT 10
        `),
        query.all(`
          SELECT COALESCE(NULLIF(TRIM(polling_station_name), ''), NULLIF(TRIM(ward), ''), 'Unassigned') as booth,
                 MAX(part_number) as part_number,
                 COUNT(*) as count
          FROM voters
          GROUP BY COALESCE(NULLIF(TRIM(polling_station_name), ''), NULLIF(TRIM(ward), ''), 'Unassigned')
          ORDER BY count DESC
          LIMIT 10
        `),
        query.all(`
          SELECT COALESCE(NULLIF(TRIM(ward), ''), NULLIF(TRIM(polling_station_name), ''), 'Unassigned') as ward, COUNT(*) as count
          FROM voters
          GROUP BY COALESCE(NULLIF(TRIM(ward), ''), NULLIF(TRIM(polling_station_name), ''), 'Unassigned')
          ORDER BY count DESC
          LIMIT 6
        `),
        query.all('SELECT status, COUNT(*) as count FROM voters GROUP BY status'),
        query.all(`
          SELECT strftime('%Y-%m', created_at) as month,
                 COUNT(*) as jobs_count,
                 COALESCE(SUM(inserted_rows), 0) as inserted_rows,
                 COALESCE(SUM(updated_rows), 0) as updated_rows,
                 COALESCE(SUM(invalid_rows), 0) as invalid_rows
          FROM import_jobs
          GROUP BY strftime('%Y-%m', created_at)
          ORDER BY month ASC
          LIMIT 12
        `),
        query.all(`
          SELECT error_type, COUNT(*) as count
          FROM import_errors
          GROUP BY error_type
          ORDER BY count DESC
          LIMIT 8
        `),
        query.get("SELECT COUNT(*) as c FROM voters WHERE mobile IS NULL OR TRIM(mobile) = ''"),
        query.get("SELECT COUNT(*) as c FROM voters WHERE epic_number IS NULL OR TRIM(epic_number) = ''"),
        query.all(`
          SELECT v.id, v.voter_login_id, v.full_name, v.mobile, v.epic_number, v.ward, v.area,
                 v.district, v.part_number, v.serial_number, v.polling_station_name, v.source_type,
                 v.status, v.created_at, u.name as associate_name
          FROM voters v
          LEFT JOIN users u ON v.associate_member_id = u.id
          ORDER BY v.created_at DESC, v.id DESC
          LIMIT 6
        `),
        query.all(`
          SELECT u.id, u.login_id, u.name, u.email, u.mobile, u.status, u.created_at,
                 mgr.name as manager_name,
                 (SELECT COUNT(*) FROM voters WHERE associate_member_id = u.id) as voter_count
          FROM users u
          LEFT JOIN users mgr ON u.managed_by_admin_id = mgr.id
          WHERE u.role = 'ASSOCIATE_MEMBER'
          ORDER BY u.created_at DESC
          LIMIT 5
        `),
        query.all(`
          SELECT id, user_name, user_role, action, target_type, target_id, details, result, created_at
          FROM audit_logs
          ORDER BY created_at DESC, id DESC
          LIMIT 6
        `),
      ]);

      return res.json({
        stats: {
          totalVoters: totalVotersRow.c,
          activeVoters: activeVotersRow.c,
          inactiveVoters: inactiveVotersRow.c,
          importedRecords: importedVotersRow.c,
          totalAdmins: totalAdminsRow.c,
          totalAssociates: totalAssociatesRow.c,
          activeAssociates: activeAssociatesRow.c,
          totalDistricts: totalDistrictsRow.c,
          totalConstituencies: totalConstituenciesRow.c,
          totalPollingStations: totalPollingStationsRow.c,
          totalPartNumbers: totalPartsRow.c,
          todayRegistrations: todayRegRow.c,
          thisMonthRegistrations: monthRegRow.c,
          failedImportRecords: failedImportRow.total,
          pendingSyncJobs: pendingSyncJobsRow.c,
          pendingConflicts: pendingConflictsRow.c,
          currentDataVersion,
          missingMobileCount: missingMobileCountRow.c,
          missingEpicCount: missingEpicCountRow.c,
        },
        systemHealth: {
          apiStatus: 'online',
          database: dbHealth,
          latestImport,
          lastSync,
        },
        trendData,
        districtDistribution,
        boothDistribution,
        wardBreakdown,
        statusBreakdown,
        monthlyImportHistory,
        qualityErrorsBreakdown,
        recentVoters,
        recentAssociates,
        recentActivity,
      });
    }

    if (user.role === 'ADMIN') {
      const scope = buildVoterScopeClause(user, { alias: 'v' });
      const where = scope.conditions.length ? `WHERE ${scope.conditions.join(' AND ')}` : '';
      const andClause = scope.conditions.length ? `WHERE ${scope.conditions.join(' AND ')} AND` : 'WHERE';

      const [
        totalAssociates,
        activeAssociates,
        totalVoters,
        activeVoters,
        thisMonthRegistrations,
        todayRegistrations,
        trendData,
        districtDistribution,
        managedAssociates,
        recentVoters,
      ] = await Promise.all([
        query.get("SELECT COUNT(*) as c FROM users WHERE role = 'ASSOCIATE_MEMBER' AND managed_by_admin_id = ?", user.id),
        query.get("SELECT COUNT(*) as c FROM users WHERE role = 'ASSOCIATE_MEMBER' AND managed_by_admin_id = ? AND status = 'ACTIVE'", user.id),
        query.get(`SELECT COUNT(*) as c FROM voters v ${where}`, ...scope.params),
        query.get(`SELECT COUNT(*) as c FROM voters v ${andClause} v.status = 'ACTIVE'`, ...scope.params),
        query.get(`SELECT COUNT(*) as c FROM voters v ${andClause} strftime('%Y-%m', v.created_at) = strftime('%Y-%m', 'now')`, ...scope.params),
        query.get(`SELECT COUNT(*) as c FROM voters v ${andClause} date(v.created_at) = date('now')`, ...scope.params),
        query.all(
          `SELECT date(v.created_at) as date, COUNT(*) as count
           FROM voters v
           ${andClause} v.created_at >= date('now', '-14 days')
           GROUP BY date(v.created_at)
           ORDER BY date ASC`,
          ...scope.params
        ),
        query.all(
          `SELECT COALESCE(NULLIF(TRIM(v.district), ''), 'Unassigned') as district, COUNT(*) as count
           FROM voters v ${where}
           GROUP BY COALESCE(NULLIF(TRIM(v.district), ''), 'Unassigned')
           ORDER BY count DESC LIMIT 6`,
          ...scope.params
        ),
        query.all(
          `SELECT u.id, u.login_id, u.name, u.email, u.mobile, u.status, u.created_at,
                  (SELECT COUNT(*) FROM voters WHERE associate_member_id = u.id) as voter_count
           FROM users u
           WHERE u.role = 'ASSOCIATE_MEMBER' AND u.managed_by_admin_id = ?
           ORDER BY voter_count DESC
           LIMIT 6`,
          user.id
        ),
        query.all(
          `SELECT v.id, v.voter_login_id, v.full_name, v.mobile, v.epic_number, v.ward, v.area,
                  v.district, v.part_number, v.polling_station_name, v.status, v.created_at, u.name as associate_name
           FROM voters v
           LEFT JOIN users u ON v.associate_member_id = u.id
           ${where}
           ORDER BY v.created_at DESC
           LIMIT 6`,
          ...scope.params
        ),
      ]);

      return res.json({
        stats: {
          totalAssociates: totalAssociates.c,
          activeAssociates: activeAssociates.c,
          totalVoters: totalVoters.c,
          activeVoters: activeVoters.c,
          thisMonthRegistrations: thisMonthRegistrations.c,
          todayRegistrations: todayRegistrations.c,
        },
        trendData,
        districtDistribution,
        managedAssociates,
        recentVoters,
      });
    }

    if (user.role === 'ASSOCIATE_MEMBER') {
      const scope = buildVoterScopeClause(user, { alias: 'v' });
      const where = scope.conditions.length ? `WHERE ${scope.conditions.join(' AND ')}` : '';
      const andClause = scope.conditions.length ? `WHERE ${scope.conditions.join(' AND ')} AND` : 'WHERE';

      const [totalVoters, activeVoters, todayRegistrations, thisMonthRegistrations, trendData, recentVoters] = await Promise.all([
        query.get(`SELECT COUNT(*) as c FROM voters v ${where}`, ...scope.params),
        query.get(`SELECT COUNT(*) as c FROM voters v ${andClause} v.status = 'ACTIVE'`, ...scope.params),
        query.get(`SELECT COUNT(*) as c FROM voters v ${andClause} date(v.created_at) = date('now')`, ...scope.params),
        query.get(`SELECT COUNT(*) as c FROM voters v ${andClause} strftime('%Y-%m', v.created_at) = strftime('%Y-%m', 'now')`, ...scope.params),
        query.all(
          `SELECT date(v.created_at) as date, COUNT(*) as count
           FROM voters v
           ${andClause} v.created_at >= date('now', '-14 days')
           GROUP BY date(v.created_at)
           ORDER BY date ASC`,
          ...scope.params
        ),
        query.all(
          `SELECT v.id, v.voter_login_id, v.full_name, v.mobile, v.epic_number, v.ward, v.area, v.district, v.part_number, v.status, v.created_at
           FROM voters v
           ${where}
           ORDER BY v.created_at DESC
           LIMIT 6`,
          ...scope.params
        ),
      ]);

      return res.json({
        stats: {
          totalVoters: totalVoters.c,
          activeVoters: activeVoters.c,
          todayRegistrations: todayRegistrations.c,
          thisMonthRegistrations: thisMonthRegistrations.c,
        },
        trendData,
        recentVoters,
      });
    }

    if (user.role === 'VOTER') {
      const voter = await query.get(
        `SELECT v.*, u.name as referred_by_name, u.login_id as referred_by_login_id, u.email as referred_by_email, u.mobile as referred_by_mobile
         FROM voters v
         LEFT JOIN users u ON v.associate_member_id = u.id
         WHERE v.user_id = ?`,
        user.id
      );
      return res.json({ voter });
    }

    return res.status(400).json({ message: 'Unknown role' });
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ message: 'Error retrieving dashboard statistics.' });
  }
});

export default router;
