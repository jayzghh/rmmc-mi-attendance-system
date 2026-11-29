-- Research evaluation questions (1–5 rating). Uses the existing
-- survey_questions / user_survey_responses tables and their RLS:
-- everyone reads questions, each user writes only their own answers
-- (unique user_id + question_id), admins read all answers.
-- Only inserts when the table is empty. Applied to the live project on 2026-10-21.
insert into public.survey_questions (question, question_type, is_required, display_order)
select q, 'rating', true, o from (values
 ('Accuracy: The system records each student''s attendance correctly.', 1),
 ('Effectiveness: The system makes attendance monitoring and reporting easier than the paper method.', 2),
 ('Efficiency: Taking and submitting attendance is fast.', 3),
 ('Ease of use: The screens are clear and easy to learn.', 4),
 ('Reliability: The system works without errors or lost records.', 5),
 ('Security: Only the right people can see and change attendance data.', 6)
) v(q, o)
where not exists (select 1 from public.survey_questions);
