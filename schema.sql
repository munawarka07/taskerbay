
-- v28_funds_posting_reports: fund_members.role ('member'|'approver'); fund_projects.next_ref/ref_prefix/cat_budgets;
-- fund_entries.ref_no/posted_at (unique per fund). fund_role(); approvers may review others' entries (not their own);
-- approval assigns a ref number (e.g. FND-0001) and posts the entry; posted amounts/details are admin-only to change.

-- v29_bills_goals_splits_dates_polls_dm: owner-only bills, savings_goals, split_groups, important_dates;
-- fund_comments (fund members read/write, notify admin/approvers/entry creator); chat_messages.to_user (direct
-- messages, visible only to the two people) and chat_messages.poll + chat_votes; private.money_date_reminders()
-- runs hourly (taskerbay-reminders) and notifies bills and important dates after 8am in each user's time zone.

-- v31_voice_summary: profiles.summary_on / summary_min (minutes after midnight, default 540 = 9 AM) / summary_days
-- (0=Sun..6=Sat); users may update them. The push function sends the daily summary at that local time with a link
-- to #summary, which opens KAI's spoken summary.
