import type { StrictRJSFSchema as JSONSchema } from '@rjsf/utils';
// The UI imports pull in browser-only modules, not needed here.
jest.mock('../components/Filters', () => ({ Filters: () => null }));
jest.mock('../../../contexts/AnalyticsContext', () => ({
	useAnalyticsContext: () => ({ state: {} }),
}));

import { listFilterQuery, loadRulesFromUrl } from './PersistentFilters';
import { parseFilterDescription } from '../components/Filters/SchemaSieve';
import { convertToPineClientFilter } from '../oData/jsonToOData';

const schema: JSONSchema = {
	type: 'object',
	properties: {
		name: { type: 'string' },
		count: { type: 'number' },
		is_active: { type: 'boolean' },
		tags: { type: 'object', properties: { key: {}, value: {} } },
		release: { enum: [null, { not: { const: null } }] },
	},
};

describe('loadRulesFromUrl', () => {
	const rejected = [
		'0[0][n]=name&0[0][o]=is&0[0][v][$raw]=x',
		'0[0][n]=name&0[0][o]=is&0[0][v][$or][0][x]=1',
		'0[0][n]=name&0[0][o]=is&0[0][v][0][$raw]=x',
		'0[0][n]=tags&0[0][o]=is&0[0][v][$raw]=x',
		'0[0][n]=tags&0[0][o]=is&0[0][v][a][b]=x',
		'0[0][n]=name&0[0][o]=is&0[0][v][not][const]',
		'0[0][n]=release&0[0][o]=is&0[0][v][not][const]=x',
		'0[0][n]=release&0[0][o]=is&0[0][v][$raw]=x',
	];
	it.each(rejected)('should reject %s and clear the search', (search) => {
		const navigate = jest.fn();
		expect(loadRulesFromUrl(search, schema, navigate)).toEqual([]);
		expect(navigate).toHaveBeenCalledWith({ search: '' }, { replace: true });
	});

	const accepted = [
		'0[0][n]=release&0[0][o]=is&0[0][v][not][const]=',
		'0[0][n]=release&0[0][o]=is&0[0][v]=',
		'0[0][n]=release&0[0][o]=is&0[0][v][not][const]',
		'0[0][n]=name&0[0][o]=is&0[0][v]=abc',
		'0[0][n]=count&0[0][o]=is&0[0][v]=5',
		'0[0][n]=is_active&0[0][o]=is&0[0][v]=true',
		'0[0][n]=name&0[0][o]=is&0[0][v][0]=a&0[0][v][1]=b',
		'0[0][n]=tags&0[0][o]=is&0[0][v][key]=a',
	];
	it.each(accepted)('should accept %s', (search) => {
		const navigate = jest.fn();
		expect(loadRulesFromUrl(search, schema, navigate)).toHaveLength(1);
		expect(navigate).not.toHaveBeenCalled();
	});
});

describe('loadRulesFromUrl null enum values', () => {
	const schema2: JSONSchema = {
		type: 'object',
		properties: {
			release: { enum: [null, { not: { const: null } }] },
		},
	};
	const load = (search: string) => loadRulesFromUrl(search, schema2, jest.fn());

	it('should read an empty value back as null', () => {
		const [rule] = load('0[0][n]=release&0[0][o]=is&0[0][v]=');
		expect(JSON.stringify(rule)).toContain('"const":null');
	});

	it('should read an empty not-null const back as not null', () => {
		const [rule] = load('0[0][n]=release&0[0][o]=is&0[0][v][not][const]=');
		expect(JSON.stringify(rule)).toContain('"not":{"const":null}');
	});
});

describe('filters saved by older versions (description without field)', () => {
	const cases: Array<
		[string, JSONSchema, string, unknown, Record<string, any>]
	> = [
		[
			'is_pinned_on__release',
			{ title: 'Release policy', enum: [null, { not: { const: null } }] },
			'is',
			{ not: { const: null } },
			{ is_pinned_on__release: { not: { const: null } } },
		],
		[
			'device_name',
			{ title: 'Name', type: ['string', 'null'] },
			'contains',
			'a',
			{ device_name: { type: 'string', regexp: { pattern: 'a', flags: 'i' } } },
		],
		[
			'api_heartbeat_state',
			{
				title: 'Heartbeat',
				type: 'string',
				oneOf: [{ title: 'Online', const: 'online' }],
			},
			'is',
			'online',
			{ api_heartbeat_state: { const: 'online' } },
		],
		[
			'is_connected_to_vpn',
			{
				title: 'Cloudlink',
				type: 'boolean',
				oneOf: [{ title: 'Disconnected', const: false }],
			},
			'is',
			false,
			{ is_connected_to_vpn: { const: false } },
		],
		[
			'is_web_accessible',
			{ title: 'Public URL', type: 'boolean', enum: [true, false] },
			'is',
			false,
			{ is_web_accessible: { const: false } },
		],
		[
			'created_at',
			{ title: 'Created on', type: 'string', format: 'date-time' },
			'is_before',
			'2026-12-15T16:41:00.000Z',
			{
				created_at: {
					type: 'string',
					format: 'date-time',
					formatMaximum: '2026-12-15T16:41:00Z',
				},
			},
		],
	];

	const filters: JSONSchema[] = cases.map(
		([field, fieldSchema, operator, value, properties]) => ({
			$id: `filter-${field}`,
			anyOf: [
				{
					$id: `rule-${field}`,
					title: operator,
					// Old format: no `field` in the description.
					description: JSON.stringify({ schema: fieldSchema, operator, value }),
					type: 'object',
					properties,
					required: [field],
				},
			],
		}),
	);
	const viewSchema: JSONSchema = {
		type: 'object',
		properties: Object.fromEntries(cases.map(([f, s]) => [f, s])),
	};

	it('should recover the field from the properties', () => {
		const rule = (filters[1].anyOf as JSONSchema[])[0];
		expect(parseFilterDescription(rule)?.field).toBe('device_name');
	});

	it('should not override an existing field', () => {
		const rule = (filters[1].anyOf as JSONSchema[])[0];
		const withField = {
			...rule,
			description: JSON.stringify({
				...JSON.parse(rule.description!),
				field: 'other',
			}),
		};
		expect(parseFilterDescription(withField)?.field).toBe('other');
	});

	it('should write the field names to the URL and load every filter back', () => {
		const search = listFilterQuery(filters, true);
		expect(search.match(/%5Bn%5D/g)).toHaveLength(filters.length);
		const navigate = jest.fn();
		const loaded = loadRulesFromUrl(search, viewSchema, navigate);
		expect(navigate).not.toHaveBeenCalled();
		expect(loaded).toHaveLength(filters.length);
	});

	it('should produce the same query after a reload as the saved filter', () => {
		const search = listFilterQuery(filters, true);
		const loaded = loadRulesFromUrl(search, viewSchema, jest.fn());
		const toPine = (f: JSONSchema) =>
			JSON.stringify(convertToPineClientFilter([], f));
		expect(loaded.map(toPine)).toEqual(filters.map(toPine));
	});
});
