import type { Express, RequestHandler } from "express";
import session from "express-session";
import connectPg from "connect-pg-simple";
import { storage } from "./storage.js";
import { db } from "./db.js";
import { users, activityLogs } from "../shared/schema.js";
import { and, eq, or } from "drizzle-orm";
import { PLANS } from "../shared/plans.js";
import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { pool } from "./db.js";

const scryptAsync = promisify(scrypt);

export function sanitizeUser<T extends { password?: unknown }>(user: T): Omit<T, "password"> {
    const { password: _password, ...safeUser } = user;
    return safeUser;
}

export function getClientIp(req: any): string | null {
    const candidates = [
        req.headers?.['x-vercel-forwarded-for'],
        req.headers?.['x-forwarded-for'],
        req.headers?.['x-real-ip'],
        req.ip,
        req.socket?.remoteAddress,
    ];
    for (const raw of candidates) {
        if (!raw) continue;
        const first = String(Array.isArray(raw) ? raw[0] : raw).split(',')[0]?.trim();
        if (!first) continue;
        const normalized = first.replace(/^::ffff:/i, '').slice(0, 64);
        if (normalized) return normalized;
    }
    return null;
}

export function normalizeEmailCanonical(email: string): string {
    const lowered = String(email || '').trim().toLowerCase();
    const parts = lowered.split('@');
    if (parts.length !== 2) return lowered;
    let [local, domain] = parts;
    if (domain === 'gmail.com' || domain === 'googlemail.com') {
        domain = 'gmail.com';
        local = local.split('+')[0].replace(/\./g, '');
    } else {
        local = local.split('+')[0];
    }
    return `${local}@${domain}`;
}

export function isRegistrationIpAllowlisted(clientIp: string | null): boolean {
    if (!clientIp) return false;
    const ip = clientIp.trim().replace(/^::ffff:/i, '');
    if (process.env.NODE_ENV !== 'production' && (ip === '127.0.0.1' || ip === '::1')) {
        return true;
    }
    const allowlist = (process.env.REGISTRATION_IP_ALLOWLIST || '')
        .split(',')
        .map((entry) => entry.trim().replace(/^::ffff:/i, ''))
        .filter(Boolean);
    return allowlist.includes(ip);
}

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16).toString("hex");
    const buf = (await scryptAsync(password, salt, 64)) as Buffer;
    return `${buf.toString("hex")}.${salt}`;
}

export function generateProvisionalPassword(): string {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = randomBytes(8);
    let code = "";
    for (let i = 0; i < 8; i++) {
        code += alphabet[bytes[i] % alphabet.length];
    }
    return `ESUP-${code.slice(0, 4)}-${code.slice(4, 8)}`;
}

async function comparePasswords(supplied: string, stored: string) {
    if (!stored || !stored.includes(".")) return false;
    const [hashed, salt] = stored.split(".");
    if (!hashed || !salt) return false;
    const hashedBuf = Buffer.from(hashed, "hex");
    const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
    if (hashedBuf.length !== suppliedBuf.length) return false;
    return timingSafeEqual(hashedBuf, suppliedBuf);
}

export function getSession() {
    const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week
    const isProduction = process.env.NODE_ENV === 'production';

    console.log(`🔌 Using PostgreSQL for sessions (${isProduction ? 'production' : 'development'})`);
    const pgStore = connectPg(session);
    const sessionStore = new pgStore({
        pool: pool!,
        createTableIfMissing: !process.env.VERCEL,
        ttl: sessionTtl / 1000, // connect-pg-simple expects seconds
        tableName: "sessions",
        errorLog: (err) => {
            console.error('❌ Session store error:', err);
        },
    });

    return session({
        secret: process.env.SESSION_SECRET || 'local-dev-secret',
        store: sessionStore,
        resave: false,
        saveUninitialized: false,
        rolling: true,
        cookie: {
            httpOnly: true,
            secure: isProduction,
            maxAge: sessionTtl,
            sameSite: isProduction ? 'none' : 'lax', // Use none for cross-site cookies if needed
        },
    });
}

declare module 'express-session' {
    interface SessionData {
        userId: string;
    }
}

export async function setupAuth(app: Express) {
    app.set("trust proxy", 1);
    app.use(getSession());

    app.post("/api/register", async (req, res) => {
        try {
            const { email, firstName, lastName, phone, plan } = req.body;

            if (!email || !firstName) {
                return res.status(400).json({ message: "Nome e e-mail são obrigatórios" });
            }

            if (!plan || !(plan in PLANS)) {
                return res.status(400).json({
                    message: "Selecione um plano para concluir a solicitação de cadastro",
                    code: "PLAN_REQUIRED",
                });
            }

            const normalizedEmail = String(email).trim().toLowerCase();
            const canonicalEmail = normalizeEmailCanonical(normalizedEmail);
            const clientIp = getClientIp(req);
            const ipAllowlisted = isRegistrationIpAllowlisted(clientIp);
            const userAgent = req.get?.('user-agent') || null;

            const existingUser = await storage.getUserByEmail(normalizedEmail);
            if (existingUser) {
                return res.status(400).json({ message: "Este e-mail já está cadastrado" });
            }

            if (!ipAllowlisted) {
                const existingEmails = await db.select({ id: users.id, email: users.email }).from(users);
                const aliasMatch = existingEmails.find(
                    (row: { id: string; email: string }) => normalizeEmailCanonical(row.email) === canonicalEmail
                );
                if (aliasMatch) {
                    try {
                        await db.insert(activityLogs).values({
                            action: 'register_blocked_alias',
                            resource: 'user',
                            ipAddress: clientIp,
                            userAgent,
                            details: {
                                email: normalizedEmail,
                                canonicalEmail,
                                matchedEmail: aliasMatch.email,
                                plan,
                            },
                        });
                    } catch (logError) {
                        console.error('Failed to log register_blocked_alias:', logError);
                    }
                    return res.status(400).json({
                        code: "EMAIL_ALIAS_EXISTS",
                        message: "Este e-mail (ou um alias da mesma caixa postal) já está cadastrado",
                    });
                }
            }

            if (plan === 'free' && clientIp && !ipAllowlisted) {
                const existingFreeByIp = await db
                    .select({ id: users.id, email: users.email, approvalStatus: users.approvalStatus })
                    .from(users)
                    .where(
                        and(
                            eq(users.registrationIp, clientIp),
                            or(eq(users.plan, 'free'), eq(users.requestedPlan, 'free'))
                        )
                    )
                    .limit(1);

                if (existingFreeByIp.length > 0) {
                    try {
                        await db.insert(activityLogs).values({
                            action: 'register_blocked_ip',
                            resource: 'user',
                            ipAddress: clientIp,
                            userAgent,
                            details: {
                                email: normalizedEmail,
                                plan,
                                matchedUserId: existingFreeByIp[0].id,
                                matchedEmail: existingFreeByIp[0].email,
                            },
                        });
                    } catch (logError) {
                        console.error('Failed to log register_blocked_ip:', logError);
                    }
                    return res.status(403).json({
                        code: "FREE_IP_LIMIT_REACHED",
                        message:
                            "Já existe uma conta gratuita associada a esta rede/IP. Para criar novas contas ou continuar usando, escolha um plano pago ou entre em contato com o suporte.",
                    });
                }
            }

            const user = await storage.createUser({
                email: normalizedEmail,
                password: '',
                firstName: String(firstName).trim(),
                lastName: lastName ? String(lastName).trim() : '',
                phone: phone ? String(phone).trim() : null,
                plan: 'pending',
                requestedPlan: plan,
                approvalStatus: 'pending',
                mustChangePassword: true,
                registrationIp: clientIp,
                planUpdatedAt: null,
                apiUsage: 0,
                apiLimit: 0,
                notificationsEnabled: true,
                autoRefreshEnabled: false,
                monitoringFrequency: 'daily',
                emailNotifications: false,
                whatsappNotifications: false,
            });

            try {
                await db.insert(activityLogs).values({
                    userId: user.id,
                    action: 'register_user',
                    resource: 'user',
                    resourceId: user.id,
                    ipAddress: clientIp,
                    userAgent,
                    details: {
                        email: user.email,
                        requestedPlan: plan,
                    },
                });
            } catch (logError) {
                console.error('Failed to log register_user:', logError);
            }

            res.status(201).json({
                pendingApproval: true,
                message: "Solicitação de cadastro enviada! Aguarde a aprovação do administrador para receber sua senha provisória.",
                user: sanitizeUser(user),
            });
        } catch (error) {
            console.error("Erro no registro:", error);
            res.status(500).json({ message: "Erro ao criar conta" });
        }
    });

    app.post("/api/login", async (req, res) => {
        try {
            console.log('🔐 Login attempt for:', req.body.email);
            const { email, password } = req.body;

            if (!email || !password) {
                return res.status(400).json({ message: "Email e senha são obrigatórios" });
            }

            const user = await storage.getUserByEmail(String(email).trim().toLowerCase()) ||
                await storage.getUserByEmail(String(email).trim());
            if (!user) {
                console.log('❌ User not found:', email);
                return res.status(401).json({ message: "E-mail ou senha incorretos" });
            }

            if (user.approvalStatus === 'pending') {
                return res.status(403).json({
                    code: "PENDING_APPROVAL",
                    message: "Seu cadastro está na fila de aprovação do administrador. Você receberá uma senha provisória assim que for aprovado.",
                });
            }

            if (user.approvalStatus === 'rejected') {
                return res.status(403).json({
                    code: "REJECTED",
                    message: "Seu cadastro não foi aprovado. Entre em contato com o suporte.",
                });
            }

            const passwordMatch = await comparePasswords(password, user.password);
            if (!passwordMatch) {
                console.log('❌ Password mismatch for:', email);
                return res.status(401).json({ message: "E-mail ou senha incorretos" });
            }

            const updatedUser = await storage.updateUser(user.id, { lastLoginAt: new Date() });
            console.log('✅ Authentication successful for:', email);

            // Save session and wait for it to complete
            req.session.userId = user.id;
            await new Promise((resolve, reject) => {
                req.session.save((err) => {
                    if (err) {
                        console.error('❌ Session save error:', err);
                        reject(err);
                    } else {
                        console.log('✅ Session saved successfully');
                        resolve(true);
                    }
                });
            });

            res.json(sanitizeUser(updatedUser));
        } catch (error: any) {
            console.error("❌ Login error:", error);
            console.error("Error stack:", error.stack);
            res.status(500).json({
                message: "Erro de conexão. Tente novamente.",
                details: process.env.NODE_ENV === 'development' ? error.message : undefined
            });
        }
    });

    app.post("/api/auth/change-password", isAuthenticated, async (req: any, res) => {
        try {
            const userId = req.session.userId;
            const { currentPassword, newPassword } = req.body;

            if (!currentPassword || !newPassword) {
                return res.status(400).json({ message: "Informe a senha provisória atual e a nova senha" });
            }

            if (String(newPassword).length < 8) {
                return res.status(400).json({ message: "A nova senha deve ter pelo menos 8 caracteres" });
            }

            if (currentPassword === newPassword) {
                return res.status(400).json({ message: "A nova senha deve ser diferente da senha provisória" });
            }

            const user = await storage.getUser(userId);
            if (!user) {
                return res.status(401).json({ message: "Usuário não encontrado" });
            }

            const matches = await comparePasswords(currentPassword, user.password);
            if (!matches) {
                return res.status(401).json({ message: "Senha provisória atual incorreta" });
            }

            const newHash = await hashPassword(newPassword);
            const updatedUser = await storage.updateUser(userId, {
                password: newHash,
                mustChangePassword: false,
            });

            res.json(sanitizeUser(updatedUser));
        } catch (error) {
            console.error("Erro ao alterar senha:", error);
            res.status(500).json({ message: "Erro ao alterar senha" });
        }
    });

    app.post("/api/logout", (req, res) => {
        req.session.destroy((err) => {
            if (err) {
                return res.status(500).json({ message: "Erro ao sair" });
            }
            res.json({ message: "Logout realizado com sucesso" });
        });
    });

    app.get("/api/auth/user", async (req, res) => {
        if (!req.session.userId) {
            return res.status(401).json({ message: "Não autenticado" });
        }

        const user = await storage.getUser(req.session.userId);
        if (!user) {
            return res.status(401).json({ message: "Usuário não encontrado" });
        }

        res.json(sanitizeUser(user));
    });
}

export const isAuthenticated: RequestHandler = (req: any, res, next) => {
    if (req.session.userId) {
        return next();
    }
    res.status(401).json({ message: "Não autorizado" });
};
