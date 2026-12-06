# APK `burarii` Schema Mapping & Privacy Alignment

Inspected source database: `Jai Anant Anuj.apk` -> `assets/www/voterlist.db` -> table `burarii` (46 columns, 85,423 records in bundled snapshot).

## Column Mapping Table

| APK `burarii` Column | Observed Profile | Central PostgreSQL Table & Column | Handling & Validation Rules |
| :--- | :--- | :--- | :--- |
| `EPIC_NO` | 85,423/85,423 non-null, unique | `voters.epic_number` | Primary matching identifier; uppercased, trimmed, validated `4-32` chars. |
| `FULL_NAME_V1` | 85,423 non-null | `voters.full_name` | Required display name; composed from `FM_NAME_V1 + LASTNAME_V1` if omitted. |
| `FM_NAME_V1` | 85,423 non-null | `voters.first_name` | Indexed for name search. |
| `LASTNAME_V1` | 85,423 non-null | `voters.surname` | Indexed for surname search. |
| `FM_NAME_ROM` | 85,423 non-null | `voters.first_name_rom` | Preserved for Romanized/phonetic search. |
| `LASTNAME_ROM` | 85,423 non-null | `voters.surname_rom` | Preserved for Romanized surname search. |
| `RLN_FULL_NM_V1` | 85,263 non-null | `voters.relative_full_name` | Relative/guardian full name. |
| `RLN_FM_NM_V1` | 85,423 non-null | `voters.relative_first_name` | Relative first name. |
| `RLN_L_NM_V1` | 85,423 non-null | `voters.relative_surname` | Relative surname. |
| `RLN_FM_NM_ROM`, `RLN_L_NM_ROM` | 85,423 non-null | Optional / ignored on central core | Not required in central table. |
| `RLN_TYPE` | 0/85,423 non-null | `voters.relation_type` | Preserved for F/H/M/O relation labels. |
| `AGE` | 77,749 non-null (contains `0`) | `voters.age` | Validated `18..120`; invalid/0 flagged in import preview/error logs. |
| `GENDER` | 77,779 non-null (`पुरुष`, `महिला`, `अन्य`, noisy `>`, `.`, `लिंग`) | `voters.gender` | Normalized to `MALE`, `FEMALE`, `OTHER`, `UNKNOWN`; corrupted symbols flagged. |
| `MOBILE_NO` | 0/85,423 non-null | `voters.mobile` | Nullable 10-digit normalized mobile; blank cells never overwrite existing DB values. |
| `updatedMobile` | 0/85,423 non-null | `voters.mobile` | Mapped to `voters.mobile` via permitted administrative correction sync. |
| `DISTRICT_V1` | 3 districts (`पटना`, `नालंदा`, `नवादा`) | `districts.name` & `voters.district` + `district_id` | Auto-linked/created in `districts` master table. |
| `DISTRICT_ROM` | 3 codes (`ptn`, `nlnd`, `nvd`) | `districts.name_rom` & `voters.district_rom` | Preserved for Romanized lookups. |
| `PART_NO` | 120 distinct parts | `polling_parts.part_number` & `voters.part_number` | Integer indexed; auto-linked in `polling_parts`. |
| `SLNOINPART` | 84,650 non-null | `voters.serial_number` | Integer indexed for part-ordered lists. |
| `PSBUILDING_NAME_V1` | 118 booths | `polling_stations.name` & `voters.polling_station_name` + `polling_station_id` | Auto-linked/created in `polling_stations`. |
| `PSBUILDING_NAME_ROM` | 118 booths | `polling_stations.name_rom` & `voters.polling_station_name_rom` | Romanized station name. |
| `VILLAGE_V1`, `VILLAGE_ROM` | 68,989 / 85,423 non-null | `voters.village`, `voters.village_rom`, `voters.area` | Indexed for village search. |
| `SECTION_NAME_V1`, `SECTION_NAME_ROM`, `SECTION_NO` | 85,422 non-null | `voters.section_name`, `voters.section_name_rom`, `voters.section_no` | Address/section metadata. |
| `C_HOUSE_NO` | 0/85,423 non-null | `voters.house_number` | Indexed for household lookups. |
| `QUALIFICATION_V1`, `OCCUPATION_V1` | 76,777 / 41,020 non-null | `voters.qualification`, `voters.occupation` | Optional non-sensitive roll attributes. |
| `पृष्ठ`, `स्रोत फाइल`, `स्रोत शीट` | Populated | `voters.source_page`, `voters.source_file`, `voters.source_sheet` | Audit provenance linked with `import_job_id`. |
| `isDead` | Default `0` | `voters.is_deceased` & `voters.status = 'DECEASED'` | Permitted administrative record status correction. |
| `problem`, `department` | 0/85,423 non-null | `voters.civic_issue_note`, `voters.civic_department` | Administrative civic grievance note only. |
| `insertedOn`, `insertedBy`, `synced` | Sync metadata | `sync_logs` + `voters.data_version` + `voters.last_modified_by` | Replaced by central monotonic `data_version` and `sync_logs`. |
| `field17`, `field18` | 0/85,423 non-null | **IGNORED** | Empty placeholder columns not copied into production. |
| `religion`, `caste` | 0/85,423 non-null | **EXCLUDED** | Blocked from import mapping, DB storage, search, analytics, and mobile sync. |
| `statusColor` | 0/85,423 non-null | **EXCLUDED** | Blocked political persuasion / support percentage profiling. |
| `hasVoteCasted` | 0/85,423 non-null | **EXCLUDED** | Blocked offline polling-day vote-status tracking. |
| `starVoter` | Default `0` | **EXCLUDED** | Excluded from targeting workflows. |
