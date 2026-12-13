import axios from 'axios';
import https from 'node:https';

export interface MarketData {
    ticker?: string;
    price?: number;
    marketCap?: number;
    currency?: string;
    updatedAt?: Date;
    source?: string;
}

const httpsAgent = new https.Agent({
    rejectUnauthorized: false,
});

const BROWSER_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'pt-BR,pt;q=0.9',
    'Referer': 'https://www.b3.com.br/',
};

const MARKET_CACHE_TTL_MS = 15 * 60 * 1000;
const SHARES_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const MAJOR_COMPANIES: Record<string, string> = {
    '33000167000101': 'PETR4',
    '33592510000154': 'VALE3',
    '60701190000104': 'ITUB4',
    '00000000000191': 'BBAS3',
    '84429695000111': 'WEGE3',
    '07526557000100': 'ABEV3',
    '00776574000156': 'AMER3',
    '02558157000162': 'VIVT3',
    '07663140002302': 'CTNM4',
    '76535764000143': 'OIBR3',
    '02351877000152': 'LWSA3',
    '60108714000105': 'BOBR4',
    '33041260000192': 'MGLU3',
    '60394079000104': 'BPAN4',
    '02685483000194': 'GGBR4',
    '07689002000189': 'EMBR3',
    '60746948000112': 'BRFS3',
    '60840055000112': 'RADL3',
    '47508411000156': 'CIEL3',
    '45246410000180': 'UGPA3',
    '61886888000109': 'CSNA3',
    '50746577000115': 'BEEF3',
    '16614075000100': 'DIRR3',
};

function normalizeString(str: string): string {
    return str
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // Remove accents
        .toUpperCase()
        .replace(/S\/A/g, ' SA ')
        .replace(/S\.A\./g, ' SA ')
        .replace(/S\.A/g, ' SA ')
        .replace(/[^A-Z0-9 ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export class MarketDataService {
    private brapiBaseUrl = 'https://brapi.dev/api';
    private hgBrasilBaseUrl = 'https://api.hgbrasil.com/finance';
    private b3ProxyBaseUrl = 'https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall';
    private recentLogs: string[] = [];
    private tickerCache = new Map<string, { data: MarketData; expiresAt: number }>();
    private sharesCache = new Map<string, { shares: number; expiresAt: number }>();

    private findMajorCompanyTicker(cleanCnpj: string): string | undefined {
        if (!cleanCnpj) return undefined;
        if (MAJOR_COMPANIES[cleanCnpj]) return MAJOR_COMPANIES[cleanCnpj];
        const root8 = cleanCnpj.slice(0, 8);
        if (root8.length === 8) {
            for (const [cnpjKey, ticker] of Object.entries(MAJOR_COMPANIES)) {
                if (cnpjKey.slice(0, 8) === root8) {
                    return ticker;
                }
            }
        }
        return undefined;
    }

    public getRecentLogs() {
        return this.recentLogs;
    }

    public clearRecentLogs() {
        this.recentLogs = [];
    }

    private get hgBrasilKey() {
        return (process.env.HG_BRASIL_API_KEY || '').trim();
    }

    private get brapiToken() {
        return (process.env.BRAPI_API_KEY || '').trim();
    }

    private logDebug(message: string) {
        const timestamp = new Date().toISOString();
        const logMessage = `[${timestamp}] ${message}\n`;
        this.recentLogs.push(logMessage);
        if (this.recentLogs.length > 100) this.recentLogs.shift();
        console.log(message);
    }

    async getMarketData(companyName: string, cnpj: string, legalNature?: string, existingTicker?: string): Promise<MarketData | null> {
        this.logDebug(`\n========== MARKET DATA SERVICE ==========`);
        this.logDebug(`🔍 Company: ${companyName}`);
        this.logDebug(`🔍 CNPJ: ${cnpj}`);
        this.logDebug(`🔍 Legal Nature: ${legalNature}`);
        this.logDebug(`🔍 Existing Ticker: ${existingTicker}`);

        const cleanCnpj = cnpj.replace(/\D/g, '');
        const isInMapping = Boolean(this.findMajorCompanyTicker(cleanCnpj));

        const normName = normalizeString(companyName);
        const normLegalNature = normalizeString(legalNature || '');

        const isSA = normName.includes(' SA ') || normName.endsWith(' SA');
        const isPublicTerm = normLegalNature.includes('ABERTA') ||
            normLegalNature.includes('SOCIEDADE ANONIMA');

        const isPublicCompany = isSA || isPublicTerm || isInMapping || Boolean(existingTicker);

        if (!isPublicCompany) {
            this.logDebug(`ℹ️ Not clearly a public company. Name: ${normName}, Legal Nature: ${normLegalNature}`);
            this.logDebug(`=========================================\n`);
            return null;
        }

        this.logDebug(`✅ Company qualified for market data search (SA: ${isSA}, Public Term: ${isPublicTerm}, In Mapping: ${isInMapping}, Has Ticker: ${Boolean(existingTicker)})`);

        try {
            const ticker = existingTicker || await this.findTicker(companyName, cleanCnpj);
            if (!ticker) {
                this.logDebug(`ℹ️ No ticker found for ${companyName}`);
                this.logDebug(`=========================================\n`);
                return null;
            }

            this.logDebug(`✅ Ticker found: ${ticker}`);

            const data = await this.fetchTickerData(ticker);
            if (data) {
                this.logDebug(`✅ Market data retrieved successfully! Ticker=${data.ticker}, Price=${data.price}, MarketCap=${data.marketCap}, Source=${data.source}`);
            } else {
                this.logDebug(`⚠️ Failed to fetch ticker data for ${ticker}`);
            }
            this.logDebug(`=========================================\n`);
            return data;
        } catch (error) {
            this.logDebug(`❌ Error in getMarketData: ${error instanceof Error ? error.message : String(error)}`);
            this.logDebug(`=========================================\n`);
            return null;
        }
    }

    private async findTicker(name: string, cnpj: string): Promise<string | null> {
        try {
            const mappedTicker = this.findMajorCompanyTicker(cnpj);
            if (mappedTicker) {
                this.logDebug(`✨ Hit major companies mapping: ${mappedTicker}`);
                return mappedTicker;
            }

            // 1. Official B3 listed-companies lookup by exact CNPJ + company name
            const b3Ticker = await this.findTickerViaB3(name, cnpj);
            if (b3Ticker) {
                this.logDebug(`✨ Official B3 API found ticker: ${b3Ticker}`);
                return b3Ticker;
            }

            // 2. Multi-stage search fallback (Brapi -> HG Brasil -> Yahoo Finance)
            const normFullName = normalizeString(name);
            const cleanName = normFullName.replace(/ SA$/g, '').trim();
            const words = cleanName.split(' ').filter(term => term.length >= 2);

            const searchStrategies = [
                cleanName,
                words.slice(0, 3).join(' '),
                words.slice(0, 2).join(' '),
                words[0],
            ].filter((s, i, self) => s && s.length >= 3 && self.indexOf(s) === i);

            for (const searchTerm of searchStrategies) {
                this.logDebug(`🔍 Trying search strategy: "${searchTerm}"`);

                if (this.brapiToken) {
                    try {
                        const response = await axios.get(`${this.brapiBaseUrl}/quote/list`, {
                            params: { search: searchTerm, token: this.brapiToken },
                            timeout: 8000,
                            httpsAgent,
                        });

                        const stocks = response.data?.stocks;
                        if (Array.isArray(stocks) && stocks.length > 0) {
                            const bestMatch = stocks.find((s: any) => {
                                const normStockName = normalizeString(s.name || '');
                                const normStockTicker = String(s.stock || '').toUpperCase();
                                return normFullName.includes(normStockName) ||
                                    normStockName.includes(normFullName) ||
                                    normFullName.includes(normStockTicker);
                            });

                            if (bestMatch) {
                                this.logDebug(`✨ Brapi strategy "${searchTerm}" found ticker: ${bestMatch.stock}`);
                                return bestMatch.stock;
                            }
                        }
                    } catch (e: any) {
                        this.logDebug(`⚠️ Search strategy "${searchTerm}" failed on Brapi: ${e.message}`);
                    }
                }

                if (this.hgBrasilKey && searchTerm.length >= 4 && searchTerm.length <= 6) {
                    try {
                        const tickerCandidate = searchTerm.substring(0, 4).toUpperCase() + '3';
                        const hgUrl = `${this.hgBrasilBaseUrl}/stock_price?key=${this.hgBrasilKey}&symbol=${tickerCandidate}`;
                        const response = await axios.get(hgUrl, { timeout: 5000, httpsAgent });
                        if (response.data?.results?.[tickerCandidate] && !response.data.results[tickerCandidate].error) {
                            return tickerCandidate;
                        }
                    } catch { }
                }

                const yahooTicker = await this.findTickerViaYahoo(searchTerm, normFullName);
                if (yahooTicker) {
                    this.logDebug(`✨ Yahoo search "${searchTerm}" found ticker: ${yahooTicker}`);
                    return yahooTicker;
                }
            }

            return null;
        } catch (error) {
            this.logDebug(`⚠️ Ticker search failed: ${error instanceof Error ? error.message : String(error)}`);
            return null;
        }
    }

    private async findTickerViaB3(companyName: string, cleanCnpj: string): Promise<string | null> {
        const cleanName = normalizeString(companyName).replace(/ SA$/g, '').trim();
        const words = cleanName.split(' ').filter(w => w.length >= 2);
        const searchTerms = Array.from(new Set([cleanName, words[0]].filter(t => t && t.length >= 2)));

        for (const term of searchTerms) {
            try {
                const listPayload = Buffer.from(
                    JSON.stringify({ language: 'pt-br', pageNumber: 1, pageSize: 20, company: term })
                ).toString('base64');

                const listRes = await fetch(`${this.b3ProxyBaseUrl}/GetInitialCompanies/${listPayload}`, {
                    headers: BROWSER_HEADERS,
                    signal: AbortSignal.timeout(8000),
                });
                if (!listRes.ok) continue;
                const listData: any = await listRes.json();

                const results: any[] = listData?.results || [];
                const root8 = cleanCnpj.slice(0, 8);
                const match = results.find((r) => {
                    const candidate = String(r?.cnpj || '').replace(/\D/g, '');
                    return candidate === cleanCnpj || (root8.length === 8 && candidate.slice(0, 8) === root8);
                });
                if (!match) continue;

                if (match.codeCVM) {
                    const detailPayload = Buffer.from(
                        JSON.stringify({ codeCVM: String(match.codeCVM), language: 'pt-br' })
                    ).toString('base64');

                    const detailRes = await fetch(`${this.b3ProxyBaseUrl}/GetDetail/${detailPayload}`, {
                        headers: BROWSER_HEADERS,
                        signal: AbortSignal.timeout(8000),
                    });
                    if (detailRes.ok) {
                        const detail: any = await detailRes.json();
                        const ticker = detail.code || detail.otherCodes?.[0]?.code;
                        if (ticker && typeof ticker === 'string') {
                            return ticker.trim().toUpperCase();
                        }
                    }
                }

                if (match.issuingCompany) {
                    return `${String(match.issuingCompany).trim().toUpperCase()}3`;
                }
            } catch (err: any) {
                this.logDebug(`⚠️ B3 discovery failed for "${term}": ${err?.message || 'Error'}`);
            }
        }
        return null;
    }

    private async findTickerViaYahoo(searchTerm: string, normFullName: string): Promise<string | null> {
        try {
            const response = await axios.get('https://query1.finance.yahoo.com/v1/finance/search', {
                params: { q: searchTerm, quotesCount: 6, newsCount: 0 },
                headers: BROWSER_HEADERS,
                timeout: 8000,
            });

            const quotes: any[] = response.data?.quotes || [];
            const saoQuotes = quotes.filter(
                (q) =>
                    q?.exchange === 'SAO' &&
                    typeof q?.symbol === 'string' &&
                    q.symbol.endsWith('.SA') &&
                    !/^[A-Z0-9]+F\.SA$/i.test(q.symbol)
            );
            if (saoQuotes.length === 0) return null;

            const nameTokens = normFullName
                .replace(/ SA$/g, '')
                .split(' ')
                .filter(w => w.length >= 3);

            const matched = saoQuotes.find((q) => {
                const candidateName = normalizeString(`${q.shortname || ''} ${q.longname || ''}`);
                return nameTokens.some((tok) => candidateName.includes(tok));
            }) || (saoQuotes.length === 1 ? saoQuotes[0] : null);

            if (matched?.symbol) {
                return String(matched.symbol).replace(/\.SA$/i, '').toUpperCase();
            }
        } catch (err: any) {
            this.logDebug(`⚠️ Yahoo search failed for "${searchTerm}": ${err?.message || 'Error'}`);
        }
        return null;
    }

    private async fetchB3TotalShares(ticker: string): Promise<number | null> {
        const issuingCompany = ticker.replace(/\d+[A-Z]?$/i, '').trim().toUpperCase();
        if (!issuingCompany) return null;

        const cached = this.sharesCache.get(issuingCompany);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.shares;
        }

        const payload = Buffer.from(
            JSON.stringify({ issuingCompany, language: 'pt-br' })
        ).toString('base64');

        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const response = await fetch(
                    `${this.b3ProxyBaseUrl}/GetListedSupplementCompany/${payload}`,
                    {
                        headers: BROWSER_HEADERS,
                        signal: AbortSignal.timeout(15000),
                    }
                );
                if (!response.ok) continue;

                const payloadData: any = await response.json();
                const item = Array.isArray(payloadData) ? payloadData[0] : payloadData;
                const rawShares = item?.totalNumberShares;
                if (!rawShares) return null;

                const digits = String(rawShares).replace(/\D/g, '');
                const totalShares = Number(digits);
                if (Number.isFinite(totalShares) && totalShares > 0) {
                    this.sharesCache.set(issuingCompany, {
                        shares: totalShares,
                        expiresAt: Date.now() + SHARES_CACHE_TTL_MS,
                    });
                    return totalShares;
                }
                return null;
            } catch (err: any) {
                this.logDebug(`⚠️ B3 shares lookup failed for ${issuingCompany} (attempt ${attempt + 1}): ${err?.message || 'Error'}`);
                if (attempt === 0) {
                    await new Promise((resolve) => setTimeout(resolve, 1000));
                }
            }
        }
        return null;
    }

    private async fetchYahooAndB3Quote(ticker: string): Promise<MarketData | null> {
        try {
            const cleanTicker = ticker.trim().toUpperCase().replace(/\.SA$/i, '');
            const [chartRes, totalShares] = await Promise.all([
                axios.get(`https://query1.finance.yahoo.com/v8/finance/chart/${cleanTicker}.SA`, {
                    params: { interval: '1d', range: '5d' },
                    headers: BROWSER_HEADERS,
                    timeout: 8000,
                }),
                this.fetchB3TotalShares(cleanTicker),
            ]);

            const meta = chartRes.data?.chart?.result?.[0]?.meta;
            if (!meta) return null;

            const rawPrice = meta.regularMarketPrice ?? meta.chartPreviousClose;
            const price = typeof rawPrice === 'number' && Number.isFinite(rawPrice) ? rawPrice : undefined;
            if (!price || price <= 0) return null;

            const marketCap =
                totalShares && totalShares > 0 ? Math.round(price * totalShares) : undefined;

            return {
                ticker: cleanTicker,
                price,
                marketCap,
                currency: meta.currency || 'BRL',
                updatedAt: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000) : new Date(),
                source: marketCap ? 'B3 / Yahoo Finance' : 'Yahoo Finance (B3)',
            };
        } catch (err: any) {
            this.logDebug(`⚠️ Yahoo/B3 quote failed for ${ticker}: ${err?.message || 'Error'}`);
            return null;
        }
    }

    private async fetchTickerData(ticker: string): Promise<MarketData | null> {
        const cacheKey = ticker.trim().toUpperCase();
        const cached = this.tickerCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            this.logDebug(`⚡ Market cache hit for ${cacheKey}`);
            return cached.data;
        }

        // 1. Try Brapi if token configured
        if (this.brapiToken) {
            try {
                this.logDebug(`🔍 Fetching data for ${ticker} from Brapi...`);
                const response = await axios.get(`${this.brapiBaseUrl}/quote/${ticker}`, {
                    params: { token: this.brapiToken },
                    timeout: 10000,
                    httpsAgent,
                });

                const result = response.data?.results?.[0];
                if (result) {
                    const data: MarketData = {
                        ticker: result.symbol,
                        price: result.regularMarketPrice,
                        marketCap: result.marketCap,
                        currency: result.currency,
                        updatedAt: new Date(result.regularMarketTime),
                        source: 'Brapi',
                    };
                    this.tickerCache.set(cacheKey, { data, expiresAt: Date.now() + MARKET_CACHE_TTL_MS });
                    return data;
                }
            } catch (brapiError: any) {
                this.logDebug(`⚠️ Brapi fetch failed: ${brapiError.message}`);
            }
        }

        // 2. Try HG Brasil if key configured
        if (this.hgBrasilKey) {
            try {
                this.logDebug(`🔍 Falling back to HG Brasil for ${ticker}...`);
                const hgUrl = `${this.hgBrasilBaseUrl}/stock_price?key=${this.hgBrasilKey}&symbol=${ticker}`;
                const response = await axios.get(hgUrl, { timeout: 10000, httpsAgent });
                const result = response.data?.results?.[ticker];

                if (result && !result.error) {
                    const data: MarketData = {
                        ticker: result.symbol,
                        price: result.price,
                        marketCap: result.market_cap,
                        currency: 'BRL',
                        updatedAt: new Date(),
                        source: 'HG Brasil',
                    };
                    this.tickerCache.set(cacheKey, { data, expiresAt: Date.now() + MARKET_CACHE_TTL_MS });
                    return data;
                }
            } catch (hgError: any) {
                this.logDebug(`❌ HG Brasil fetch failed: ${hgError.message}`);
            }
        }

        // 3. Free B3 Official + Yahoo Finance fallback (no API key required)
        const freeData = await this.fetchYahooAndB3Quote(ticker);
        if (freeData) {
            this.tickerCache.set(cacheKey, { data: freeData, expiresAt: Date.now() + MARKET_CACHE_TTL_MS });
            return freeData;
        }

        return null;
    }
}

export const marketDataService = new MarketDataService();
