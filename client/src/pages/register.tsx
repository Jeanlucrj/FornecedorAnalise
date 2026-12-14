import { useState } from 'react';
import { useLocation, Link } from 'wouter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, Check, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { BrandLogo } from '@/components/ui/brand-logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { useToast } from '@/hooks/use-toast';
import { PLANS, type PlanType } from '@shared/plans';

const PLAN_OPTIONS: Array<{ id: PlanType; badge?: string }> = [
    { id: 'free' },
    { id: 'basic' },
    { id: 'professional', badge: 'Mais Popular' },
    { id: 'enterprise' },
];

export default function RegisterPage() {
    const [, setLocation] = useLocation();
    const { toast } = useToast();
    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
    });
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [submittedInfo, setSubmittedInfo] = useState<{
        email: string;
        firstName: string;
        plan: PlanType;
    } | null>(null);

    const searchParams = new URLSearchParams(window.location.search);
    const planParam = searchParams.get('plan');
    const initialPlan: PlanType | '' = planParam && planParam in PLANS ? (planParam as PlanType) : '';
    const [selectedPlan, setSelectedPlan] = useState<PlanType | ''>(initialPlan);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');

        if (!selectedPlan) {
            setError('Selecione um plano para concluir sua solicitação de cadastro.');
            setIsLoading(false);
            return;
        }

        try {
            const response = await fetch('/api/register', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    email: formData.email,
                    firstName: formData.firstName,
                    lastName: formData.lastName,
                    phone: formData.phone,
                    plan: selectedPlan,
                }),
            });

            const data = await response.json();

            if (response.ok) {
                toast({
                    title: "Solicitação enviada!",
                    description: "Seu cadastro entrou na fila de aprovação do administrador.",
                });
                setSubmittedInfo({
                    email: formData.email.trim().toLowerCase(),
                    firstName: formData.firstName.trim(),
                    plan: selectedPlan,
                });
            } else {
                setError(data.message || 'Falha ao enviar solicitação de cadastro');
            }
        } catch (err) {
            console.error('Register error:', err);
            setError('Erro de conexão. Tente novamente.');
        } finally {
            setIsLoading(false);
        }
    };

    if (submittedInfo) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-background px-4 py-8 relative">
                <div className="fixed top-4 right-4 z-50">
                    <ThemeToggle />
                </div>
                <Card className="w-full max-w-lg border-border shadow-lg" data-testid="card-register-pending">
                    <CardHeader className="text-center">
                        <div className="flex justify-center mb-4">
                            <BrandLogo size="lg" showTagline />
                        </div>
                        <div className="mx-auto w-14 h-14 rounded-full bg-amber-500/10 flex items-center justify-center mb-2">
                            <Clock className="w-7 h-7 text-amber-500" />
                        </div>
                        <CardTitle className="text-2xl font-bold">Cadastro enviado para aprovação!</CardTitle>
                        <CardDescription>
                            Olá, <strong>{submittedInfo.firstName}</strong>. Sua solicitação foi registrada na fila do administrador.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="rounded-lg border border-border bg-muted/40 p-4 space-y-2 text-sm">
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">E-mail de acesso:</span>
                                <span className="font-medium text-foreground">{submittedInfo.email}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Plano solicitado:</span>
                                <span className="font-semibold text-primary">
                                    {PLANS[submittedInfo.plan].name} ({PLANS[submittedInfo.plan].features[0]})
                                </span>
                            </div>
                        </div>

                        <Alert>
                            <CheckCircle2 className="h-4 w-4 text-primary" />
                            <AlertDescription className="text-sm leading-relaxed">
                                Assim que o administrador aprovar seu cadastro, ele enviará uma <strong>senha provisória</strong> para você fazer o primeiro login e definir sua senha pessoal.
                            </AlertDescription>
                        </Alert>

                        <div className="flex flex-col sm:flex-row gap-3 pt-2">
                            <Button className="flex-1" onClick={() => setLocation('/login')}>
                                Ir para Login
                            </Button>
                            <Button variant="outline" className="flex-1" onClick={() => setLocation('/')}>
                                Voltar para o site
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-background px-4 py-8 relative">
            <div className="fixed top-4 right-4 z-50">
                <ThemeToggle />
            </div>
            <Card className="w-full max-w-2xl border-border shadow-lg">
                <CardHeader className="text-center">
                    <div className="flex justify-center mb-4">
                        <BrandLogo size="lg" showTagline />
                    </div>
                    <CardTitle className="text-2xl font-bold">Solicitar Acesso</CardTitle>
                    <CardDescription>
                        Preencha seus dados e escolha um plano. Após aprovação do administrador, você receberá sua senha provisória.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label htmlFor="firstName">Nome *</Label>
                                <Input
                                    id="firstName"
                                    placeholder="Ex: João"
                                    value={formData.firstName}
                                    onChange={(e) => setFormData(prev => ({ ...prev, firstName: e.target.value }))}
                                    required
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="lastName">Sobrenome *</Label>
                                <Input
                                    id="lastName"
                                    placeholder="Ex: Silva"
                                    value={formData.lastName}
                                    onChange={(e) => setFormData(prev => ({ ...prev, lastName: e.target.value }))}
                                    required
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <Label htmlFor="email">E-mail Corporativo *</Label>
                                <Input
                                    id="email"
                                    type="email"
                                    placeholder="seu@empresa.com.br"
                                    value={formData.email}
                                    onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                                    required
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="phone">WhatsApp / Telefone</Label>
                                <Input
                                    id="phone"
                                    type="tel"
                                    placeholder="(11) 99999-9999"
                                    value={formData.phone}
                                    onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value }))}
                                />
                            </div>
                        </div>

                        <div className="space-y-2 pt-2">
                            <Label>
                                Escolha seu plano <span className="text-destructive">*</span>
                            </Label>
                            <p className="text-xs text-muted-foreground">
                                É necessário selecionar um plano para enviar a solicitação de cadastro.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                {PLAN_OPTIONS.map(({ id, badge }) => {
                                    const planInfo = PLANS[id];
                                    const isSelected = selectedPlan === id;
                                    return (
                                        <button
                                            key={id}
                                            type="button"
                                            onClick={() => setSelectedPlan(id)}
                                            data-testid={`register-plan-${id}`}
                                            className={`relative text-left rounded-lg border-2 p-3 transition-all ${
                                                isSelected
                                                    ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                                                    : 'border-border hover:border-primary/50 bg-card'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-semibold text-sm text-foreground">
                                                        {planInfo.name}
                                                    </span>
                                                    {badge && (
                                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-primary text-primary-foreground">
                                                            {badge}
                                                        </span>
                                                    )}
                                                </div>
                                                <div
                                                    className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                                        isSelected
                                                            ? 'border-primary bg-primary text-primary-foreground'
                                                            : 'border-muted-foreground/40'
                                                    }`}
                                                >
                                                    {isSelected && <Check className="w-3 h-3" />}
                                                </div>
                                            </div>
                                            <div className="mt-1 flex items-baseline gap-1">
                                                <span className="text-base font-bold text-foreground">
                                                    {planInfo.price === 0 ? 'R$ 0' : `R$ ${planInfo.price}`}
                                                </span>
                                                <span className="text-xs text-muted-foreground">/mês</span>
                                            </div>
                                            <p className="text-xs text-muted-foreground mt-1">
                                                {planInfo.features[0]}
                                            </p>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {error && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>{error}</AlertDescription>
                            </Alert>
                        )}

                        <Button
                            type="submit"
                            className="w-full"
                            disabled={isLoading}
                            data-testid="button-register-submit"
                        >
                            {isLoading ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Enviando solicitação...
                                </>
                            ) : (
                                'Solicitar Cadastro'
                            )}
                        </Button>
                    </form>
                </CardContent>
                <CardFooter className="flex flex-col space-y-4 border-t pt-6 bg-muted/30 rounded-b-lg">
                    <p className="text-sm text-center text-muted-foreground w-full">
                        Já possui conta aprovada ou senha provisória?{' '}
                        <Link href="/login" className="text-primary font-medium hover:underline">
                            Fazer login
                        </Link>
                    </p>
                </CardFooter>
            </Card>
        </div>
    );
}
