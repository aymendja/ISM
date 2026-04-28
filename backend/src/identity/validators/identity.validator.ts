// src/validators/identity.validator.ts
// pure functions, no DB calls, no side effects.
// Each function returns an array of error strings (empty = valid).

import {
  CreateIdentityBody,
  UpdateIdentityBody,
  ChangeStatusBody,
  IdentityStatus,
  IdentityType,
  Identity,
  UpgradeIdentityBody,
} from '../types/identity.types';

// Helpers 
const EMAIL_RE = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;
const PHONE_RE = /^0\d{9}$/;   // format(10-digit): 0XXXXXXXXX

function isValidDate(str: string): boolean {
  const regex = /^\d{4}-\d{2}-\d{2}$/;
  if (!regex.test(str)) return false;

  const [year, month, day] = str.split("-").map(Number);
  const date = new Date(year, month - 1, day);

  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

//  Sub-category sets 
const VALID_SUB: Record<IdentityType, string[]> = {
  student: ['undergraduate', 'continuing_education', 'phd', 'international_exchange'],
  faculty: ['tenured', 'adjunct_part_time', 'visiting_researcher'],
  staff: ['administrative', 'technical', 'temporary'],
  external: ['contractor_vendor', 'alumni'],
};

// Allowed status transitions 
// Mirrors the DB validate_status_transition() function — kept here too so the
// API can return a helpful error message before hitting the DB.
const ALLOWED_TRANSITIONS: Partial<Record<IdentityStatus, IdentityStatus[]>> = {
  pending: ['active', 'inactive'],
  active: ['suspended', 'inactive'],
  suspended: ['active'],
  inactive: ['archived'],
};

export function isValidTransition(from: IdentityStatus, to: IdentityStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}


// Create validation 
export function validateCreate(body: CreateIdentityBody): string[] {
  const errors: string[] = [];

  // Identity type & sub-category
  const validTypes: IdentityType[] = ['student', 'faculty', 'staff', 'external'];
  if (!validTypes.includes(body.identity_type)) {
    errors.push(`identity_type must be one of: ${validTypes.join(', ')}`);
  } else if (!VALID_SUB[body.identity_type].includes(body.sub_category)) {
    // errors.push(
    //   `sub_category "${body.sub_category}" is not valid for type "${body.identity_type}". ` +
    //   `Expected one of: ${VALID_SUB[body.identity_type].join(', ')}`
    // );
    errors.push('sub_category is required');
  }

  // Names
  if (!body.first_name || body.first_name.trim().length < 2)
    errors.push('first_name must be at least 2 characters');
  if (!body.last_name || body.last_name.trim().length < 2)
    errors.push('last_name must be at least 2 characters');

  // Date of birth
  if (!body.date_of_birth) {
    errors.push('date_of_birth is required YYYY-MM-DD');
  } else if (!isValidDate(body.date_of_birth)) {
    errors.push('date_of_birth is not a valid date and fromat must be YYYY-MM-DD');
  } else {
    const dob = new Date(body.date_of_birth);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (dob >= today)
      errors.push('date_of_birth cannot be today or in the future');

    // Minimum age 16 for all users.
    const age = today.getFullYear() - dob.getFullYear();
    const hadBirthday =
      today.getMonth() > dob.getMonth() ||
      (today.getMonth() === dob.getMonth() && today.getDate() >= dob.getDate());
    const realAge = hadBirthday ? age : age - 1;
    if (realAge < 16)
      errors.push('must be at least 16 years old');

  }

  // Required text fields
  if (!body.place_of_birth?.trim()) errors.push('place_of_birth is required');
  if (!body.nationality?.trim()) errors.push('nationality is required');
  if (!body.gender) errors.push('gender is required (male | female)');

  // Email
  if (!body.personal_email) {
    errors.push('personal_email is required');
  } else if (!EMAIL_RE.test(body.personal_email)) {
    errors.push('personal_email is not a valid email address');
  }

  // Phone
  if (!body.phone_number) {
    errors.push('phone_number is required');
  } else if (!PHONE_RE.test(body.phone_number)) {
    errors.push('phone_number must be 10 digits starting with 0 (e.g. 0555123456)');
  }

  if (!body.detail) {
    errors.push(`detail is required for ${body.identity_type}`)
  }

  // Type-specific detail validation
  if (body.detail) {
    errors.push(...validateDetail(body.identity_type, body.sub_category, body.detail));
  }

  return errors;
}

/** Eligibility for role upgrade (source row); does not validate new field payloads. */
export function validateUpgradeEligibility(
  source: Pick<Identity, 'identity_type' | 'status'>,
  newType: IdentityType
): string[] {
  const errors: string[] = [];
  const allowed: IdentityStatus[] = ['active', 'pending'];
  if (!allowed.includes(source.status)) {
    errors.push('Cannot upgrade an identity that is not active or pending');
  }
  if (source.identity_type === newType) {
    errors.push(`new_type must differ from the current identity_type (${source.identity_type})`);
  }
  return errors;
}

/** Validates upgrade request body shape + same rules as create for the new identity payload. */
export function validateUpgradeBody(body: UpgradeIdentityBody): string[] {
  const errors: string[] = [];
  const asCreate: CreateIdentityBody = {
    identity_type: body.new_type,
    sub_category: body.new_sub_category,
    first_name: body.first_name,
    last_name: body.last_name,
    date_of_birth: body.date_of_birth,
    place_of_birth: body.place_of_birth,
    nationality: body.nationality,
    gender: body.gender,
    personal_email: body.personal_email,
    phone_number: body.phone_number,
    detail: body.detail,
  };
  errors.push(...validateCreate(asCreate));
  return errors;
}


//  Update validation 
export function validateUpdate(body: UpdateIdentityBody): string[] {
  const errors: string[] = [];

  if (body.first_name !== undefined && body.first_name.trim().length < 2)
    errors.push('first_name must be at least 2 characters');
  if (body.last_name !== undefined && body.last_name.trim().length < 2)
    errors.push('last_name must be at least 2 characters');
  if (body.date_of_birth !== undefined && !isValidDate(body.date_of_birth))
    errors.push('date_of_birth is not a valid date and fromat must be YYYY-MM-DD')
  if (body.personal_email !== undefined && !EMAIL_RE.test(body.personal_email))
    errors.push('personal_email is not a valid email address');
  if (body.phone_number !== undefined && !PHONE_RE.test(body.phone_number))
    errors.push('phone_number must be 10 digits starting with 0');

  return errors;
}


//  Status change validation 
export function validateStatusChange(
  current: IdentityStatus,
  body: ChangeStatusBody
): string[] {
  const errors: string[] = [];

  const valid: IdentityStatus[] = ['pending', 'active', 'suspended', 'inactive', 'archived'];
  if (!valid.includes(body.new_status))
    errors.push(`new_status must be one of: ${valid.join(', ')}`);
  else if (!isValidTransition(current, body.new_status))
    errors.push(`Status transition from "${current}" to "${body.new_status}" is not allowed`);

  return errors;
}


//  Detail required field validation per type 
function validateDetail(
  type: IdentityType,
  sub: string,
  detail: Record<string, unknown>
): string[] {
  const errors: string[] = [];

  if (type === 'student') {
    if (!detail.program) errors.push('detail.program is required for students');
    if (!detail.entry_year) errors.push('detail.entry_year is required for students');
    if (!detail.faculty_name) errors.push('detail.faculty_name is required for students');
    if (!detail.department) errors.push('detail.department is required for students');

    // PhD students need a supervisor
    if (sub === 'phd' && !detail.supervisor_id)
      errors.push('detail.supervisor_id is required for PhD students');
  }

  if (type === 'faculty') {
    if (!detail.rank) errors.push('detail.rank is required for faculty');
    if (!detail.employment_category) errors.push('detail.employment_category is required for faculty');
    if (!detail.appointment_start_date) errors.push('detail.appointment_start_date is required for faculty');
    if (!detail.primary_department) errors.push('detail.primary_department is required for faculty');
    if (!detail.contract_type) errors.push('detail.contract_type is required for faculty');
    if (!detail.contract_start_date) errors.push('detail.contract_start_date is required for faculty');
  }

  if (type === 'staff') {
    if (!detail.assigned_department) errors.push('detail.assigned_department is required for staff');
    if (!detail.job_title) errors.push('detail.job_title is required for staff');
    if (!detail.entry_date) errors.push('detail.entry_date is required for staff');
  }

  return errors;
}