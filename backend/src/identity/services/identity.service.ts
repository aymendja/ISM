// src/services/identity.service.ts
// Sits between controllers and repositories.
// Handles transactions and orchestrates multi-step operations.

import { Pool } from 'pg';
import {
  CreateIdentityBody,
  UpdateIdentityBody,
  ChangeStatusBody,
  SearchQuery,
  FullIdentity,
  Identity,
  UpgradeIdentityBody,
} from '../types/identity.types';
import {
  validateCreate,
  validateUpdate,
  validateStatusChange,
  validateUpgradeEligibility,
  validateUpgradeBody,
} from '../validators/identity.validator';
import * as repo from '../repositories/identity.repository';

export class IdentityService {
  constructor(private pool: Pool) { }

  // Create  ====================================
  async create(body: CreateIdentityBody) {
    // 1. validate input
    const errors = validateCreate(body);
    if (errors.length) return { success: false as const, errors };

    // 2. duplicate check before opening a transaction
    const dupes = await repo.findDuplicates(this.pool, body.first_name, body.last_name, body.date_of_birth);
    if (dupes.length) {
      return {
        success: false as const,
        errors: [`duplicate: an identity with the same name and date of birth already exists (${dupes[0].identity_id})`]
      };
    }

    // 3. run inside a transaction
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const identity = await repo.createIdentity(client, body);
      await client.query('COMMIT');

      return { success: true as const, data: identity };
    } catch (err: unknown) {
      await client.query('ROLLBACK');

      const msg = err instanceof Error ? err.message : 'Database error';
      return { success: false as const, errors: [msg] };
    } finally {
      client.release();
    }
  }

  // Upgrade (new identity + supersede source) ====================================
  async upgrade(sourceIdentityId: string, body: UpgradeIdentityBody) {
    const source = await repo.getIdentityById(this.pool, sourceIdentityId);
    if (!source) {
      return { success: false as const, code: 'NOT_FOUND' as const, errors: ['Identity not found'] };
    }

    const eligErrors = validateUpgradeEligibility(source, body.new_type);
    if (eligErrors.length) {
      return { success: false as const, code: 'BAD_REQUEST' as const, errors: eligErrors };
    }

    const payloadErrors = validateUpgradeBody(body);
    if (payloadErrors.length) {
      return { success: false as const, code: 'BAD_REQUEST' as const, errors: payloadErrors };
    }

    const createBody: CreateIdentityBody = {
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

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { oldProfile, newProfile } = await repo.upgradeIdentity(client, sourceIdentityId, createBody);
      await client.query('COMMIT');
      return {
        success: true as const,
        data: { old_identity: oldProfile, new_identity: newProfile },
      };
    } catch (err: unknown) {
      await client.query('ROLLBACK');
      const msg = err instanceof Error ? err.message : 'Database error';
      return { success: false as const, code: 'BAD_REQUEST' as const, errors: [msg] };
    } finally {
      client.release();
    }
  }

  // Read  ====================================
  // byID
  async getById(identity_id: string): Promise<FullIdentity | null> {
    return repo.getIdentityById(this.pool, identity_id);
  }

  // serachquery param
  async search(query: SearchQuery) {
    const { rows, total } = await repo.searchIdentities(this.pool, query);
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);
    return {
      data: rows,
      meta: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    };
  }

  // all history
  async getHistory(identity_id: string) {
    const exists = await repo.getIdentityById(this.pool, identity_id);
    if (!exists) return { success: false as const, errors: ['Identity not found'] }
    return repo.getHistory(this.pool, identity_id);
  }

  // status history
  async getStatusTransitions(identity_id: string) {
    const exists = await repo.getIdentityById(this.pool, identity_id);
    if (!exists) return { success: false as const, errors: ['Identity not found'] }
    return repo.getStatusTransitions(this.pool, identity_id);
  }

  // Update  ====================================
  async update(identity_id: string, body: UpdateIdentityBody) {
    // 1. Check existence
    const current = await repo.getIdentityById(this.pool, identity_id);
    if (!current) return { success: false as const, errors: ['Identity not found'] };

    // 2. Validate changes
    const errors = validateUpdate(body);
    if (errors.length) return { success: false as const, errors };

    // 3. Apply update in a transaction (writes history rows too)
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await repo.updateIdentity(client, identity_id, current, body);
      await client.query('COMMIT');
      return { success: true as const, data: updated };
    } catch (err: unknown) {
      await client.query('ROLLBACK');
      const msg = err instanceof Error ? err.message : 'Database error';
      return { success: false as const, errors: [msg] };
    } finally {
      client.release();
    }
  }

  // Status change 
  async changeStatus(identity_id: string, body: ChangeStatusBody) {
    // 1. Check existence
    const current = await repo.getIdentityById(this.pool, identity_id);
    if (!current) return { success: false as const, errors: ['Identity not found'] };

    // 2. Validate transition (also validated by DB trigger — this gives a nicer error first)
    const errors = validateStatusChange(current.status!, body);
    if (errors.length) return { success: false as const, errors };

    // 3. Run the update (trigger writes to status_transitions automatically)
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await repo.changeStatus(
        client, identity_id, body.new_status, body.reason, body.changed_by
      );
      await client.query('COMMIT');
      return { success: true as const, data: updated };
    } catch (err: unknown) {
      await client.query('ROLLBACK');
      const msg = err instanceof Error ? err.message : 'Database error';
      return { success: false as const, errors: [msg] };
    } finally {
      client.release();
    }
  }

  // Delete  ====================================
  async delete(identity_id: string) {
    const exists = await repo.getIdentityById(this.pool, identity_id);
    if (!exists) return { success: false as const, errors: ['Identity not found'] };

    const deleted = await repo.deleteIdentity(this.pool, identity_id);
    if (!deleted) return { success: false as const, errors: ['Delete failed'] };

    return { success: true as const, message: `Identity ${identity_id} deleted successfully` };
  }
}


// Helper 
// Removes keys whose value is null from a flat object.
// Keeps the API response clean — a faculty profile won't include student fields.
function stripNulls(obj: Identity | FullIdentity): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null));
}