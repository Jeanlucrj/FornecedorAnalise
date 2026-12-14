import { scoringService } from "./services/scoringService.js";
import {
  users,
  suppliers,
  validations,
  partners,
  alerts,
  type User,
  type UpsertUser,
  type Supplier,
  type InsertSupplier,
  type Validation,
  type InsertValidation,
  type Partner,
  type InsertPartner,
  type Alert,
  type InsertAlert,
} from "../shared/schema.js";
import { db } from "./db.js";
import { eq, desc, and, or, like, gte, lte, count, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

function reviewStatus(row: Validation, supplier?: Supplier | null): Validation {
  const cadastral = row.cadastralStatus as any;
  // Preserve stored history. Project legacy assessments affected by the former IE rule on read.
  if (supplier && cadastral?.assessment && !cadastral.assessment.version && cadastral.status &&
      /inabilitad|suspens|baixad|cassad|irregular|cancelad|nula/i.test(cadastral.sintegra?.situacaoCadastral || '')) {
    const result = {...row, cadastralStatus: {...cadastral}};
    result.score = scoringService.calculateRiskScore({...supplier, legalStatus: cadastral.status,
      legalSituation: cadastral.situation},result);
    result.cadastralStatus.assessment.originalScore = row.score;
    const risk = row.riskAnalysis as any;
    if (risk?.riskFactors?.some((text: string) => text.startsWith('SINTEGRA irregular'))) {
      result.riskAnalysis = {...risk, legacyScore: true, riskFactors: risk.riskFactors.filter(
        (text: string) => !text.startsWith('SINTEGRA irregular'))};
    }
    result.status = scoringService.classification(result.score,result);
    return result;
  }
  if (row.status === 'inconclusive') {
    const normalized = row.score >= 80 ? 'approved' : row.score >= 50 ? 'attention' : 'rejected';
    return { ...row, status: normalized };
  }
  return row;
}

export interface IStorage {
  // User operations (required for Replit Auth)
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  upsertUser(user: UpsertUser): Promise<User>;
  createUser(user: UpsertUser): Promise<User>;
  updateUser(id: string, userData: Partial<User>): Promise<User>;

  // Supplier operations
  getSupplier(id: string): Promise<Supplier | undefined>;
  getSupplierByCnpj(cnpj: string): Promise<Supplier | undefined>;
  createSupplier(supplier: InsertSupplier): Promise<Supplier>;
  updateSupplier(id: string, supplier: Partial<InsertSupplier>): Promise<Supplier>;

  // Validation operations
  getValidation(id: string): Promise<Validation | undefined>;
  getValidationsByUser(userId: string, limit?: number, offset?: number): Promise<Validation[]>;
  getValidationsWithSuppliers(userId: string, filters?: any): Promise<any[]>;
  createValidation(validation: InsertValidation): Promise<Validation>;
  updateValidation(id: string, validation: Partial<InsertValidation>): Promise<Validation>;

  // Partner operations
  getPartnersBySupplier(supplierId: string): Promise<Partner[]>;
  createPartner(partner: InsertPartner): Promise<Partner>;
  replacePartnersForSupplier(supplierId: string, partnerList: InsertPartner[]): Promise<Partner[]>;

  // Alert operations
  getAlertsByUser(userId: string, unreadOnly?: boolean): Promise<Alert[]>;
  createAlert(alert: InsertAlert): Promise<Alert>;
  markAlertAsRead(id: string, userId: string): Promise<Alert | undefined>;

  // Statistics
  getUserStats(userId: string): Promise<any>;
  getScoreDistribution(userId: string): Promise<any>;

  // API usage tracking
  incrementApiUsage(userId: string): Promise<void>;
  reserveApiUsage(userId: string): Promise<User | undefined>;
  releaseApiUsage(userId: string): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  private async maybeResetMonthlyUsage(user: User): Promise<User> {
    if ((user.apiUsage ?? 0) <= 0) return user;
    const refDate = user.updatedAt || user.planUpdatedAt || user.createdAt;
    if (!refDate) return user;
    const ref = new Date(refDate);
    if (Number.isNaN(ref.getTime())) return user;
    const now = new Date();
    const isPastMonth =
      ref.getFullYear() < now.getFullYear() ||
      (ref.getFullYear() === now.getFullYear() && ref.getMonth() < now.getMonth());
    if (!isPastMonth) return user;

    const [updated] = await db
      .update(users)
      .set({ apiUsage: 0, updatedAt: now })
      .where(eq(users.id, user.id))
      .returning();
    return updated ?? { ...user, apiUsage: 0, updatedAt: now };
  }

  // User operations
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user ? this.maybeResetMonthlyUsage(user) : undefined;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async createUser(userData: UpsertUser): Promise<User> {
    const [user] = await db.insert(users).values(userData).returning();
    return user;
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    const [user] = await db
      .insert(users)
      .values(userData)
      .onConflictDoUpdate({
        target: users.email,
        set: {
          ...userData,
          updatedAt: new Date(),
        },
      })
      .returning();
    return user;
  }

  async updateUser(id: string, userData: Partial<User>): Promise<User> {
    const [user] = await db
      .update(users)
      .set({
        ...userData,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  // Supplier operations
  async getSupplier(id: string): Promise<Supplier | undefined> {
    const [supplier] = await db.select().from(suppliers).where(eq(suppliers.id, id));
    return supplier;
  }

  async getSupplierByCnpj(cnpj: string): Promise<Supplier | undefined> {
    const [supplier] = await db.select().from(suppliers).where(eq(suppliers.cnpj, cnpj));
    return supplier;
  }

  async createSupplier(supplier: InsertSupplier): Promise<Supplier> {
    const [created] = await db.insert(suppliers).values(supplier).returning();
    return created;
  }

  async updateSupplier(id: string, supplier: Partial<InsertSupplier>): Promise<Supplier> {
    const [updated] = await db
      .update(suppliers)
      .set({ ...supplier, updatedAt: new Date() })
      .where(eq(suppliers.id, id))
      .returning();
    return updated;
  }

  // Validation operations
  async getValidation(id: string): Promise<Validation | undefined> {
    const [validation] = await db.select().from(validations).where(eq(validations.id, id));
    return validation && reviewStatus(validation, validation.supplierId ? await this.getSupplier(validation.supplierId) : null);
  }

  async getValidationsByUser(userId: string, limit = 10, offset = 0): Promise<Validation[]> {
    const rows = await this.getValidationsWithSuppliers(userId, {limit, offset});
    return rows.map(row => row.validation);
  }

  async getValidationsWithSuppliers(userId: string, filters: any = {}): Promise<any[]> {
    const conditions = [eq(validations.userId, userId)];

    if (filters.search) {
      conditions.push(
        or(
          like(suppliers.companyName, `%${filters.search}%`),
          like(suppliers.cnpj, `%${filters.search}%`)
        )!
      );
    }

    if (filters.status) {
      conditions.push(filters.status === 'attention'
        ? or(eq(validations.status,'attention'), eq(validations.status,'inconclusive'))!
        : eq(validations.status, filters.status));
    }

    if (filters.dateFrom) {
      conditions.push(gte(validations.createdAt, new Date(filters.dateFrom)));
    }

    if (filters.dateTo) {
      conditions.push(lte(validations.createdAt, new Date(filters.dateTo)));
    }

    return await db
      .select({
        validation: validations,
        supplier: suppliers,
      })
      .from(validations)
      .leftJoin(suppliers, eq(validations.supplierId, suppliers.id))
      .where(and(...conditions))
      .orderBy(desc(validations.createdAt))
      .limit(filters.limit || 50)
      .offset(filters.offset || 0)
      .then((rows: {validation: Validation; supplier: Supplier | null}[]) => rows.map(row => ({...row,validation:reviewStatus(row.validation, row.supplier)})));
  }

  async createValidation(validation: InsertValidation): Promise<Validation> {
    const [created] = await db.insert(validations).values(validation).returning();

    // Create alert for low scores (below 50)
    if (created.score < 50) {
      await this.createAlert({
        userId: created.userId,
        type: 'low_score',
        title: 'Fornecedor com Score Baixo',
        description: `Fornecedor validado com score ${created.score}/100. Requer atenção imediata.`,
        severity: 'high',
        isRead: false,
      });
    }

    return created;
  }

  async updateValidation(id: string, validation: Partial<InsertValidation>): Promise<Validation> {
    const [updated] = await db
      .update(validations)
      .set({ ...validation, updatedAt: new Date() })
      .where(eq(validations.id, id))
      .returning();
    return updated;
  }

  // Partner operations
  async getPartnersBySupplier(supplierId: string): Promise<Partner[]> {
    return await db.select().from(partners).where(eq(partners.supplierId, supplierId));
  }

  async createPartner(partner: InsertPartner): Promise<Partner> {
    const [created] = await db.insert(partners).values(partner).returning();
    return created;
  }

  async replacePartnersForSupplier(supplierId: string, partnerList: InsertPartner[]): Promise<Partner[]> {
    await db.delete(partners).where(eq(partners.supplierId, supplierId));
    if (partnerList.length === 0) {
      return [];
    }
    return await db.insert(partners).values(partnerList).returning();
  }

  // Alert operations
  async getAlertsByUser(userId: string, unreadOnly = false): Promise<Alert[]> {
    const conditions = [eq(alerts.userId, userId)];

    if (unreadOnly) {
      conditions.push(eq(alerts.isRead, false));
    }

    return await db
      .select()
      .from(alerts)
      .where(and(...conditions))
      .orderBy(desc(alerts.createdAt));
  }

  async createAlert(alert: InsertAlert): Promise<Alert> {
    const [created] = await db.insert(alerts).values(alert).returning();
    return created;
  }

  async markAlertAsRead(id: string, userId: string): Promise<Alert | undefined> {
    const [updated] = await db
      .update(alerts)
      .set({ isRead: true })
      .where(and(eq(alerts.id, id), eq(alerts.userId, userId)))
      .returning();
    return updated;
  }

  // Statistics
  // Recalculate only legacy assessments that were affected by the old registration rule.
  private async scoresForDashboard(userId: string): Promise<number[]> {
    const scores: {id:string;score:number}[] = await db.select({id:validations.id,score:validations.score})
      .from(validations).where(eq(validations.userId,userId));
    const affected: {validation:Validation;supplier:Supplier|null}[] = await db
      .select({validation:validations,supplier:suppliers}).from(validations)
      .leftJoin(suppliers,eq(validations.supplierId,suppliers.id))
      .where(and(eq(validations.userId,userId),
        sql`${validations.cadastralStatus}->'assessment' IS NOT NULL
        AND ${validations.cadastralStatus}->'assessment'->>'version' IS NULL
        AND ${validations.cadastralStatus}->'sintegra'->>'situacaoCadastral' ~* 'inabilitad|suspens|baixad|cassad|irregular|cancelad|nula'`));
    const adjusted = new Map(affected.map(r => [r.validation.id,reviewStatus(r.validation,r.supplier).score]));
    return scores.map(r => adjusted.get(r.id) ?? r.score);
  }

  async getUserStats(userId: string): Promise<any> {
    const scores = await this.scoresForDashboard(userId);
    const [alertsCount] = await db
      .select({ count: count() })
      .from(alerts)
      .where(and(eq(alerts.userId, userId), eq(alerts.isRead, false)));

    const [user] = await db.select().from(users).where(eq(users.id, userId));

    return {
      validated: scores.length,
      averageScore: scores.length ? Math.round(scores.reduce((a,b) => a+b,0)/scores.length) : 0,
      alerts: alertsCount.count || 0,
      remaining: Math.max(0, (user?.apiLimit || 0) - (user?.apiUsage || 0)),
    };
  }

  async getScoreDistribution(userId: string): Promise<any> {
    const validationList = (await this.scoresForDashboard(userId)).map(score => ({score}));

    const total = validationList.length;
    if (total === 0) {
      return { high: 0, medium: 0, low: 0 };
    }

    const high = validationList.filter((v: { score: number }) => v.score >= 80).length;
    const medium = validationList.filter((v: { score: number }) => v.score >= 50 && v.score < 80).length;
    const low = validationList.filter((v: { score: number }) => v.score < 50).length;

    // Distribute rounding remainders so the three percentages sum to 100.
    const raw = [high, medium, low].map(n => n * 100 / total);
    const percentages = raw.map(Math.floor);
    const remainder = 100 - percentages.reduce((sum, value) => sum + value, 0);
    const order = [0, 1, 2].sort((a, b) =>
      (raw[b] - percentages[b]) - (raw[a] - percentages[a]));
    for (const i of order.slice(0, remainder)) percentages[i]++;
    return {high: percentages[0], medium: percentages[1], low: percentages[2]};
  }

  // API usage tracking
  async incrementApiUsage(userId: string): Promise<void> {
    await db
      .update(users)
      .set({
        apiUsage: sql`COALESCE(${users.apiUsage}, 0) + 1`,
        updatedAt: new Date()
      })
      .where(eq(users.id, userId));
  }

  async reserveApiUsage(userId: string): Promise<User | undefined> {
    const user = await this.getUser(userId);
    if (!user) return undefined;

    const [updated] = await db
      .update(users)
      .set({
        apiUsage: sql`COALESCE(${users.apiUsage}, 0) + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(users.id, userId),
          sql`COALESCE(${users.apiUsage}, 0) < COALESCE(${users.apiLimit}, 0)`
        )
      )
      .returning();
    return updated;
  }

  async releaseApiUsage(userId: string): Promise<void> {
    await db
      .update(users)
      .set({
        apiUsage: sql`GREATEST(COALESCE(${users.apiUsage}, 0) - 1, 0)`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  }
}

export const storage = new DatabaseStorage();
