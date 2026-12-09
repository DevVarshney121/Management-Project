-- ============================================================================
-- REFERENCE SCHEMA FOR MANAGEMENT PROJECT (Applied via Supabase Migration)
-- Tables use `mgmt_` prefix so WhatsApp Notification tables remain untouched.
-- ============================================================================

create table if not exists public.mgmt_settings (
  id bigint generated always as identity primary key,
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  pg_name text not null default 'The Elite Stay PG',
  admin_password_hash text,
  client_password_hash text,
  owner_dob_hash text,
  owner_phone text not null default '918006234586',
  client_phone text not null default '',
  whatsapp_mode text not null default 'web' check (whatsapp_mode in ('web', 'desktop')),
  google_backup_webhook text not null default '',
  brevo_api_key text not null default '',
  mail_from_email text not null default '',
  expense_columns jsonb default null,
  expense_owners jsonb default null,
  payment_columns jsonb default null,
  payment_due_day integer not null default 5,
  payment_penalty_per_day numeric(10,2) not null default 100,
  visitor_webhook_secret text not null default '',
  visitor_sheet_csv_url text not null default '',
  visitor_form_url text not null default 'https://forms.gle/sQusQkz8KfgMtGpJ9',
  ai_provider text not null default 'auto',
  ai_api_key text not null default '',
  ai_model text not null default 'gemini-2.5-flash',
  ai_storage_retention text not null default 'immediate',
  otp_hash text,
  otp_expires_at timestamptz,
  otp_attempts integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.mgmt_profiles (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  billing_month text not null check (billing_month ~ '^\d{4}-\d{2}$'),
  form_timestamp timestamptz not null default now(),
  email text not null default '',
  resident_type text not null default 'Student' check (resident_type in ('Student', 'Employee')),
  full_name text not null,
  mobile_number text not null,
  college_name text not null default '',
  course_program text not null default '',
  study_year text not null default '',
  guardian_name text not null default '',
  guardian_mobile text not null default '',
  home_address text not null default '',
  booking_date date,
  shifting_date date,
  room_number text not null default '',
  room_type text not null default 'Three sharing',
  booking_amount numeric(12,2) not null default 0,
  registration_fee numeric(12,2) not null default 0,
  monthly_rent numeric(12,2) not null default 0,
  security_deposit numeric(12,2) not null default 0,
  payment_mode text not null default 'Online',
  payment_receipt_url text not null default '',
  aadhaar_front_url text not null default '',
  aadhaar_back_url text not null default '',
  your_id_url text not null default '',
  emp_contact_name text not null default '',
  emp_contact_mobile text not null default '',
  company_name text not null default '',
  company_address text not null default '',
  notes text not null default '',
  is_favorite boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mgmt_pdf_backups (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  module text not null default 'profiles',
  billing_month text not null check (billing_month ~ '^\d{4}-\d{2}$'),
  record_count integer not null default 0,
  total_monthly_rent numeric(12,2) not null default 0,
  file_name text not null,
  storage_path text not null,
  trigger_event text not null default 'auto_sync',
  created_at timestamptz not null default now()
);

create table if not exists public.mgmt_expenses (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  billing_month text not null check (billing_month ~ '^\d{4}-\d{2}$'),
  expense_timestamp timestamptz not null default now(),
  expense_date date not null default current_date,
  week_number integer not null default 1 check (week_number between 1 and 4),
  email text not null default '',
  expense_frequency text not null default 'Daily Expense'
    check (expense_frequency in ('Daily Expense', 'Monthly Expense', 'All Bills & Receipts', 'Weekly Expense', 'Utility / Bill')),
  submitted_by text not null default '',
  category_amounts jsonb not null default '{}'::jsonb,
  bill_files jsonb not null default '{}'::jsonb,
  total_amount numeric(12,2) not null default 0,
  receipt_url text not null default '',
  notes text not null default '',
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mgmt_notifications (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  billing_month text not null default '',
  title text not null,
  message text not null,
  target_role text not null default 'both' check (target_role in ('admin', 'client', 'both')),
  category text not null default 'report',
  whatsapp_sent_admin boolean not null default false,
  whatsapp_sent_client boolean not null default false,
  is_read_admin boolean not null default false,
  is_read_client boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.mgmt_payments (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  billing_month text not null check (billing_month ~ '^\d{4}-\d{2}$'),
  payment_timestamp timestamptz not null default now(),
  email text not null default '',
  resident_type text not null default 'Student' check (resident_type in ('Student', 'Employee')),
  full_name text not null,
  mobile_number text not null,
  room_number text not null default '',
  room_type text not null default 'Three sharing',
  fee_month_label text not null default '',
  monthly_rent numeric(12,2) not null default 0,
  amount_type text not null default 'Monthly Rent',
  amount_paid numeric(12,2) not null default 0,
  payment_date date,
  due_date date,
  payment_mode text not null default 'UPI',
  payment_status text not null default 'Paid' check (payment_status in ('Paid', 'Partial', 'Unpaid', 'Overdue')),
  penalty_amount numeric(12,2) not null default 0,
  penalty_per_day numeric(10,2) not null default 100,
  delay_days integer not null default 0,
  receipt_url text not null default '',
  rating numeric(3,1) not null default 0,
  notes text not null default '',
  custom_fields jsonb not null default '{}'::jsonb,
  last_reminded_at timestamptz,
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mgmt_ai_files (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  billing_month text not null default '',
  title text not null,
  file_name text not null,
  file_type text not null check (file_type in ('pdf', 'png')),
  storage_path text not null,
  size_bytes bigint not null default 0,
  status text not null default 'active' check (status in ('active', 'trashed')),
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.mgmt_ai_chats (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin', 'client')),
  title text not null default 'New Chat',
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mgmt_showcase_items (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  billing_month text not null check (billing_month ~ '^\d{4}-\d{2}$'),
  entry_date date not null default current_date,
  week_number integer not null default 1 check (week_number between 1 and 4),
  period_type text not null default 'daily' check (period_type in ('daily', 'weekly', 'monthly')),
  media_type text not null default 'image' check (media_type in ('image', 'pdf')),
  category text not null default 'PG Campus & Rooms',
  title text not null,
  description text not null default '',
  file_name text not null,
  storage_path text not null,
  size_bytes bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.mgmt_visitors (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  billing_month text not null check (billing_month ~ '^\d{4}-\d{2}$'),
  visit_timestamp timestamptz not null default now(),
  full_name text not null,
  mobile_number text not null default '',
  room_required text not null default 'Two sharing',
  referral_source text not null default 'Google',
  visit_status text not null default 'New' check (visit_status in ('New', 'Contacted', 'Visited', 'Converted', 'Closed')),
  source text not null default 'manual' check (source in ('google_form', 'google_sheet', 'manual')),
  external_key text not null default '',
  notes text not null default '',
  converted_profile_id bigint references public.mgmt_profiles(id) on delete set null,
  is_favorite boolean not null default false,
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mgmt_staff_employees (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  emp_code text not null,
  full_name text not null,
  role text not null default 'Staff',
  mobile_number text not null default '',
  joining_date date not null default current_date,
  leaving_date date,
  employment_status text not null default 'Active' check (employment_status in ('Active', 'Left')),
  current_salary numeric(12,2) not null default 0 check (current_salary >= 0),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, emp_code)
);

create table if not exists public.mgmt_staff_salary_changes (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  employee_id bigint not null references public.mgmt_staff_employees(id) on delete cascade,
  effective_from date not null default current_date,
  billing_month text not null check (billing_month ~ '^\d{4}-\d{2}$'),
  emp_code text not null,
  full_name text not null,
  role text not null default '',
  previous_salary numeric(12,2),
  new_salary numeric(12,2) not null check (new_salary >= 0),
  change_amount numeric(12,2),
  change_percent numeric(8,4),
  reason text not null default 'Salary revision',
  approved_by text not null default 'Owner',
  created_at timestamptz not null default now()
);

create table if not exists public.mgmt_staff_payroll (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  employee_id bigint not null references public.mgmt_staff_employees(id) on delete cascade,
  billing_month text not null check (billing_month ~ '^\d{4}-\d{2}$'),
  payroll_month_date date,
  emp_code text not null,
  full_name text not null,
  role text not null default '',
  base_salary numeric(12,2) check (base_salary is null or base_salary >= 0),
  extra_payment numeric(12,2) check (extra_payment is null or extra_payment >= 0),
  deduction numeric(12,2) check (deduction is null or deduction >= 0),
  final_salary numeric(12,2) check (final_salary is null or final_salary >= 0),
  payment_status text not null default 'Pending Entry' check (payment_status in ('Pending Entry', 'Not Paid', 'Paid')),
  payment_date date,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
