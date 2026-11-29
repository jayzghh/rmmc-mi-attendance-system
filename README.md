# RMMC-MI Attendance System

A web app that replaces paper attendance sheets. Instructors take attendance for
each class, and the department can see attendance records and reports in one place.

> **Student project.** Made as a BS Information Technology capstone project at
> RMMC-MI. It is **not** an official system of the school. The school's name,
> seal and photos belong to their owners.

**Live site:** https://faculty-depthub.netlify.app

## What it does

**Instructors**
- Join a class with an assignment code from the admin
- Take attendance (Present, Late, Absent) for each class meeting
- See each student's attendance rate and submit class reports

**Admin (department head)**
- Set up classes, subjects and departments
- Import class lists from Excel
- See attendance records, reports and an audit log
- Get early warnings for students with many absences (for example, 3 absences in a row)
- Export reports as PDF or Excel, or print them

**Everyone**
- Sign in with a username, Gmail and password, or Google
- Messages and notifications inside the app
- Light and dark mode

## Built with

- React 18, TypeScript, Vite, Tailwind CSS
- Supabase: sign-in, PostgreSQL database with Row Level Security, Realtime, Edge Functions
- Netlify (hosting)
- Cloudflare Turnstile (bot check on sign-in forms)

## Run it on your computer

1. Install [Node.js](https://nodejs.org) and [pnpm](https://pnpm.io).
2. Run `pnpm install`.
3. Copy `.env.example` to `.env` and fill in the values from **your own** Supabase project.
4. Run the SQL files in `database/` in your Supabase project's SQL Editor.
5. Run `pnpm dev`, then open http://localhost:8080.

Run the tests with `pnpm test`.

## Security

- Secret keys live only in `.env` (never uploaded) and in the hosting settings.
- The website only uses the public Supabase key. Every table is protected with Row Level Security.
