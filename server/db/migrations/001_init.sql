create table accounts (
  id bigserial primary key,
  login_id text not null,
  login_key text not null unique,
  name text not null,
  department text null,
  role text not null check (role in ('employee', 'canteen', 'admin')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  disabled_at timestamptz null,
  password_hash text not null,
  must_change_password boolean not null,
  failed_attempts int not null default 0,
  locked_until timestamptz null,
  created_at timestamptz not null,
  check ((role = 'canteen') = (department is null))
);
create index accounts_status_idx on accounts (status);
create index accounts_department_idx on accounts (department);

create table sessions (
  token_hash bytea primary key,
  account_id bigint not null references accounts(id),
  created_at timestamptz not null
);
create index sessions_account_idx on sessions (account_id);

create table menu_days (
  day date primary key,
  status text not null check (status in ('published', 'closed', 'withdrawn')),
  a_name text null,
  b_name text null,
  a_spicy boolean not null default false,
  b_spicy boolean not null default false,
  generation int not null default 1,
  published_at timestamptz null,
  updated_at timestamptz null,
  withdrawn_at timestamptz null,
  voided_count int not null default 0,
  check (extract(isodow from day) between 1 and 5),
  check ((status = 'published') = (a_name is not null and b_name is not null))
);

create table orders (
  account_id bigint not null references accounts(id),
  day date not null,
  choice text not null check (choice in ('A', 'B', 'NONE')),
  generation int not null,
  seen_name text null,
  seen_spicy boolean null,
  updated_at timestamptz not null,
  primary key (account_id, day)
);
create index orders_day_idx on orders (day);

create table settings (
  key text primary key,
  value text not null
);
