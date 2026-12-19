export type Role = 'employee' | 'canteen' | 'admin';
export type Choice = 'A' | 'B' | 'NONE';

export interface AccountRow {
  id: string; // bigint 以字符串返回
  login_id: string;
  login_key: string;
  name: string;
  department: string | null;
  role: Role;
  status: 'active' | 'disabled';
  disabled_at: Date | null;
  password_hash: string;
  must_change_password: boolean;
  failed_attempts: number;
  locked_until: Date | null;
  created_at: Date;
}

export interface MenuRow {
  day: string;
  status: 'published' | 'closed' | 'withdrawn';
  a_name: string | null;
  b_name: string | null;
  a_spicy: boolean;
  b_spicy: boolean;
  generation: number;
  published_at: Date | null;
  updated_at: Date | null;
  withdrawn_at: Date | null;
  voided_count: number;
}

export interface OrderRow {
  account_id: string;
  day: string;
  choice: Choice;
  generation: number;
  seen_name: string | null;
  seen_spicy: boolean | null;
  updated_at: Date;
}
