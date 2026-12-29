import type { Expense } from './types';

// #603 — which currencies an expense can be paid in, and which one is likely.

/** What the rate service (Frankfurter) had on 2026-12-25, without USD, XDR and CNH. */
export const CURRENCIES: string[] = (
	'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD ' +
	'CAD CDF CHF CLP CMD CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GGP ' +
	'GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS IMP INR IQD IRR ISK JEP JMD JOD JPY KES KGS KHR ' +
	'KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN ' +
	'MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR ' +
	'SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX UYU ' +
	'UZS VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG'
).split(' ');

// Shared currencies first; then one country each. USD where people pay in dollars.
const COUNTRIES_BY_CURRENCY: Record<string, string> = {
	USD: 'US AS BQ EC FM GU IO MH MP PA PR PW SV TC TL UM VG VI',
	EUR: 'AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT',
	XOF: 'BF BJ CI GW ML NE SN TG',
	XAF: 'CF CG CM GA GQ TD',
	XCD: 'AG AI DM GD KN LC MS VC',
	XPF: 'NC PF WF',
	XCG: 'CW SX',
	AUD: 'AU CC CX HM KI NF NR TV',
	NZD: 'NZ CK NU PN TK',
	GBP: 'GB GS',
	DKK: 'DK FO GL',
	NOK: 'NO BV SJ',
	CHF: 'CH LI',
	ILS: 'IL PS',
	MAD: 'MA EH'
};
const ONE_EACH =
	'AE:AED AF:AFN AL:ALL AM:AMD AO:AOA AR:ARS AW:AWG AZ:AZN BA:BAM BB:BBD BD:BDT BH:BHD BI:BIF BM:BMD ' +
	'BN:BND BO:BOB BR:BRL BS:BSD BT:BTN BW:BWP BY:BYN BZ:BZD CA:CAD CD:CDF CL:CLP CN:CNY CO:COP CR:CRC ' +
	'CU:CUP CV:CVE CZ:CZK DJ:DJF DO:DOP DZ:DZD EG:EGP ER:ERN ET:ETB FJ:FJD FK:FKP GE:GEL GG:GGP GH:GHS ' +
	'GI:GIP GM:GMD GN:GNF GT:GTQ GY:GYD HK:HKD HN:HNL HT:HTG HU:HUF ID:IDR IM:IMP IN:INR IQ:IQD IR:IRR ' +
	'IS:ISK JE:JEP JM:JMD JO:JOD JP:JPY KE:KES KG:KGS KH:KHR KM:KMF KP:KPW KR:KRW KW:KWD KY:KYD KZ:KZT ' +
	'LA:LAK LB:LBP LK:LKR LR:LRD LS:LSL LY:LYD MD:MDL MG:MGA MK:MKD MM:MMK MN:MNT MO:MOP MR:MRU MU:MUR ' +
	'MV:MVR MW:MWK MX:MXN MY:MYR MZ:MZN NA:NAD NG:NGN NI:NIO NP:NPR OM:OMR PE:PEN PG:PGK PH:PHP PK:PKR ' +
	'PL:PLN PY:PYG QA:QAR RO:RON RS:RSD RU:RUB RW:RWF SA:SAR SB:SBD SC:SCR SD:SDG SE:SEK SG:SGD SH:SHP ' +
	'SL:SLE SO:SOS SR:SRD SS:SSP ST:STN SY:SYP SZ:SZL TH:THB TJ:TJS TM:TMT TN:TND TO:TOP TR:TRY TT:TTD ' +
	'TW:TWD TZ:TZS UA:UAH UG:UGX UY:UYU UZ:UZS VE:VES VN:VND VU:VUV WS:WST YE:YER ZA:ZAR ZM:ZMW ZW:ZWG';

export const COUNTRY_CURRENCY = new Map<string, string>([
	...Object.entries(COUNTRIES_BY_CURRENCY).flatMap(([currency, countries]) =>
		countries.split(' ').map((c): [string, string] => [c, currency])
	),
	...ONE_EACH.split(' ').map((pair) => pair.split(':') as [string, string])
]);

/** The currency for an ISO 3166 country code, in any letter case. */
export function currencyForCountry(code: string): string | null {
	return COUNTRY_CURRENCY.get(code.toUpperCase()) ?? null;
}

const names = new Intl.DisplayNames('en', { type: 'currency' });

export function currencyName(code: string): string {
	return names.of(code) ?? code;
}

/** Decimals the currency uses: 0 for yen, 2 for pesos. */
export function currencyDigits(code: string): number {
	return (
		new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions()
			.maximumFractionDigits ?? 2
	);
}

/** The currencies of the trip's phases, in the order given, once each, without USD. */
export function localCurrencies(phases: { country_code?: string }[]): string[] {
	const found = phases.map((p) => currencyForCountry(p.country_code ?? ''));
	return [...new Set(found)].filter((c): c is string => c !== null && c !== 'USD');
}

/** The currency of the newest expense this member logged; 'USD' if none. */
export function lastCurrency(expenses: Expense[], memberId: string): string {
	let newest: Expense | null = null;
	for (const e of expenses) {
		if (e.created_by === memberId && (!newest || e.created > newest.created)) newest = e;
	}
	return newest?.local_currency || 'USD';
}
