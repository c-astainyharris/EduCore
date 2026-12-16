-- One teacher remark per student per period, and one principal remark per student per semester
-- (RES-09). Saving again replaces the text. Adds a unique index only: no data is changed or
-- removed, and the table has no rows before this phase.
CREATE UNIQUE INDEX comments_one_per_term ON comments (student_id, scope, scope_id, kind);
