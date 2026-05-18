-- Distinct terminal statuses after a grade is persisted (success) vs grading-only failures.

alter type public.analysis_status add value if not exists 'graded';
alter type public.analysis_status add value if not exists 'grading_failed';
