// src/controllers/identity.controller.ts
// Handles HTTP only: parsing req, calling service, sending res.
// No business logic, no SQL here.

import { Request, Response } from 'express';
import { IdentityService } from '../services/identity.service';
import {
  CreateIdentityBody,
  UpdateIdentityBody,
  ChangeStatusBody,
  SearchQuery,
  UpgradeIdentityBody,
} from '../types/identity.types';

export class IdentityController {
  constructor(private service: IdentityService) { }

  // POST  /api/identities =========================
  create = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.create(req.body as CreateIdentityBody);

    if (!result.success) { res.status(400).json({ success: false, error: result.errors }); return; }

    console.log(`🤵 Identity created successfully. ID: ${result.data.identity_id}`)
    res.status(201).json({
      success: true,
      message: `Identity created successfully. ID: ${result.data.identity_id}`,
      data: result.data,
    });
  };

  // POST  /api/identities/:id/upgrade =========================
  upgrade = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.upgrade(req.params.id as string, req.body as UpgradeIdentityBody);

    if (!result.success) {
      const status = result.code === 'NOT_FOUND' ? 404 : 400;
      res.status(status).json({ success: false, errors: result.errors });
      return;
    }

    res.status(201).json({
      success: true,
      message: 'Identity upgraded successfully',
      data: result.data,
    });
  };

  // GET  /api/identities/:id =========================
  getById = async (req: Request, res: Response): Promise<void> => {
    const identity = await this.service.getById(req.params.id as string);

    if (!identity) { res.status(400).json({ success: false, message: 'Identity not found' }); return; }

    console.log(`🪪 fetched identity by ID: ${identity.identity_id}`);
    res.json({ sucess: true, data: identity });
  }

  // GET  /api/identities  =========================
  search = async (req: Request, res: Response): Promise<void> => {
    const query: SearchQuery = {
      name: req.query.name as string | undefined,
      email: req.query.email as string | undefined,
      type: req.query.type as SearchQuery['type'],
      sub_category: req.query.sub_category as string | undefined,
      status: req.query.status as SearchQuery['status'],
      department: req.query.department as string | undefined,
      year: req.query.year ? Number(req.query.year) : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 20,
    }

    const result = await this.service.search(query);
    //console.log(`🔍 query search by `, query);
    res.json({ success: true, ...result });
  }

  // PATCH  /api/identities/:id  =========================
  update = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.update(req.params.id as string, req.body as UpdateIdentityBody);

    if (!result.success) { res.status(400).json({ success: false, errors: result.errors }); return; }

    console.log(`✍️ updated ID: ${req.params.id}`)
    res.json({ success: true, message: 'Identity updated successfully', data: result.data })
  }

  // PATCH  /api/identities/:id/status  =========================
  changeStatus = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.changeStatus(req.params.id as string, req.body as ChangeStatusBody);

    if (!result.success) { res.status(400).json({ success: false, errors: result.errors }); return; }

    console.log(`✍️ changeStatus ID: ${req.params.id}`)
    res.json({ success: true, message: 'Status updated successfully', data: result.data });
  };

  // GET  /api/identities/:id/history =========================
  getHistory = async (req: Request, res: Response): Promise<void> => {
    const history = await this.service.getHistory(req.params.id as string);
    if (history === null) {
      res.status(404).json({ success: false, message: 'Identity not found' });
      return;
    }
    res.json({ success: true, data: history });
  };

  // GET  /api/identities/:id/history =========================
  getStatusHistory = async (req: Request, res: Response): Promise<void> => {
    const transitions = await this.service.getStatusTransitions(req.params.id as string);
    if (transitions === null) {
      res.status(404).json({ success: false, message: 'Identity not found' });
      return;
    }
    res.json({ success: true, data: transitions });
  };

  // DELETE /api/identities/:id ==============================
  delete = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.delete(req.params.id as string);

    if (!result.success) { res.status(404).json({ success: false, errors: result.errors }); return; }

    console.log(`🗑️ deleted successfully: ${req.params.id}`)
    res.json({ success: true, message: result.message });
  }
}