// src/types/identity.types.ts

// this interface mirro the postgreSQL schema 1 to 1
// No ORM, we map raw query results to these types manually

// ---- Enums (keep in sync with DB)
export type IdentityStatus = 'pending' | 'active' | 'suspended' | 'inactive' | 'archived';
export type IdentityType = 'student' | 'faculty' | 'staff' | 'external';
export type GenderType = 'male' | 'female';

export type StudentCategory = 'undergraduate' | 'continuing_education' | 'phd' | 'international_exchange';
export type FacultyCategory = 'tenured' | 'adjunct_part_time' | 'visiting_researcher';
export type StaffCategory = 'administrative' | 'technical' | 'temporary';
export type ExternalCategory = 'contractor_vendor' | 'alumni';

export type StudentAcademicStatus = 'active' | 'suspended' | 'graduated' | 'expelled';
export type HsDiplomaHonors = 'NONE' | 'FAIRLY_GOOD' | 'GOOD' | 'VERY_GOOD' | 'EXCELLENT';
export type FacultyRank = 'professor' | 'associate_professor' | 'assistant_professor' | 'lecturer' | 'researcher';
export type ContractType = 'permanent' | 'fixed_term' | 'hourly' | 'visiting';


// ---- Core identity row
export interface Identity {
  identity_id: string;
  identity_type: IdentityType;
  sub_category: string;
  status: IdentityStatus;
  first_name: string;
  last_name: string;
  date_of_birth: string;   // ISO date string  "YYYY-MM-DD"
  place_of_birth: string;
  nationality: string;
  gender: GenderType;
  personal_email: string;
  phone_number: string;
  /** Present on identities created via POST .../upgrade (points at the superseded record). */
  upgraded_from_id?: string | null;
  created_at: string;
  updated_at: string;
}

// ---- Sub-table rows 
export interface StudentDetail {
  identity_id: string;
  national_id_number: string | null;
  hs_diploma_type: string | null;
  hs_diploma_year: number | null;
  hs_diploma_honors: HsDiplomaHonors | null;
  program: string;
  entry_year: number;
  academic_status: StudentAcademicStatus;
  faculty_name: string;
  department: string;
  group_name: string | null;
  scholarship: boolean;
  supervisor_id: string | null;
  phd_start_date: string | null;
  phd_expected_end: string | null;
}

export interface FacultyDetail {
  identity_id: string;
  rank: FacultyRank;
  employment_category: FacultyCategory;
  appointment_start_date: string;
  primary_department: string;
  secondary_departments: string[] | null;
  office_building: string | null;
  office_floor: number | null;
  office_room: string | null;
  phd_institution: string | null;
  research_areas: string[] | null;
  habilitation: boolean;
  contract_type: ContractType;
  contract_start_date: string;
  contract_end_date: string | null;
  teaching_hours_per_year: number | null;
}

export interface StaffDetail {
  identity_id: string;
  assigned_department: string;
  job_title: string;
  grade: string | null;
  entry_date: string;
}

export interface ExternalDetail {
  identity_id: string;
  company_name: string | null;
  access_purpose: string | null;
  access_start_date: string | null;
  access_end_date: string | null;
  graduation_year: number | null;
  graduated_program: string | null;
  alumni_network_opt_in: boolean | null;
}

// ---------------------------------------------
// ---- Full profile (identity + detail joined)
// ---------------------------------------------
// Partial<>  = is a built-in typescript utility type
// - it make all properties optional 
// & = intersection
export type FullIdentity =
  | (Identity & StudentDetail)
  | (Identity & FacultyDetail)
  | (Identity & StaffDetail)
  | (Identity & ExternalDetail);


// ---- Request body shapes  (what API accepts)
export interface CreateIdentityBody {
  identity_type: IdentityType;
  sub_category: string;
  first_name: string;
  last_name: string;
  date_of_birth: string;
  place_of_birth: string;
  nationality: string;
  gender: GenderType;
  personal_email: string;
  phone_number: string;
  detail: Record<string, unknown>;
}

/** POST /api/identities/:id/upgrade — new role fields are explicit; core fields match create. */
export interface UpgradeIdentityBody {
  new_type: IdentityType;
  new_sub_category: string;
  first_name: string;
  last_name: string;
  date_of_birth: string;
  place_of_birth: string;
  nationality: string;
  gender: GenderType;
  personal_email: string;
  phone_number: string;
  detail: Record<string, unknown>;
}

export interface UpdateIdentityBody {
  first_name?: string;
  last_name?: string;
  date_of_birth?: string;
  place_of_birth?: string;
  nationality?: string;
  gender?: GenderType;
  personal_email?: string;
  phone_number?: string;
  detail?: Record<string, unknown>;
}

export interface ChangeStatusBody {
  new_status: IdentityStatus;
  reason?: string;
  changed_by?: string;
}

export interface SearchQuery {
  name?: string;   // searches first_name OR last_name
  email?: string;
  type?: IdentityType;
  sub_category?: string;
  status?: IdentityStatus;
  department?: string;
  year?: number;   // entry_year for students / appointment year for faculty
  page?: number;
  limit?: number;
}
