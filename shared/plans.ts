export const PLANS = {
    free: {
        name: "Gratuito",
        price: 0,
        limit: 5,
        features: [
            "5 validações/mês",
            "Relatórios básicos",
            "Suporte por email"
        ]
    },
    basic: {
        name: "Básico",
        price: 147,
        limit: 500,
        features: [
            "500 validações/mês",
            "Monitoramento contínuo",
            "Relatórios avançados",
            "API de integração",
            "Suporte prioritário"
        ]
    },
    professional: {
        name: "Profissional",
        price: 297,
        limit: 1000,
        features: [
            "1.000 validações/mês",
            "Monitoramento contínuo",
            "Relatórios avançados",
            "API de integração",
            "Suporte prioritário"
        ]
    },
    enterprise: {
        name: "Empresarial",
        price: 997,
        limit: 999999, // Unlimited
        features: [
            "Validações ilimitadas",
            "White-label",
            "Integração completa",
            "Suporte dedicado",
            "Treinamento incluso"
        ]
    }
};

export type PlanType = keyof typeof PLANS;

export function hasActivePlan(plan?: string | null): boolean {
    if (!plan) return false;
    return plan in PLANS || plan === "pro";
}
