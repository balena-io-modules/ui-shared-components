import React, { useEffect, useMemo } from 'react';
import { faTable } from '@fortawesome/free-solid-svg-icons/faTable';
import type { LensTemplate } from '..';
import type { CollectionLensRendererProps } from '.';
import { DEFAULT_ITEMS_PER_PAGE, getFromLocalStorage } from '../../utils';
import { Table } from '../../components/Table';
import type { TableSortOptions, TagField } from '../../components/Table/utils';
import {
	TAG_COLUMN_PREFIX,
	useColumns,
} from '../../components/Table/useColumns';
import { useTagActions } from '../../components/Table/useTagActions';
import { AddTagHandler } from '../../components/Table/AddTagHandler';
import { Box, styled, Tooltip, Typography } from '@mui/material';
import { Copy } from '../../../Copy';
import type { RJSTEntityPropertyDefinition } from '../../schemaOps';
import { useAnalyticsContext } from '../../../../contexts/AnalyticsContext';
import { token } from '../../../../utils/token';

const TagContainer = styled(Box)({
	border: `0.5px solid ${token('color.border.accent')}`,
	borderRadius: token('shape.borderRadius.sm'),
	color: token('color.text'),
	backgroundColor: token('color.bg.accent'),
	position: 'relative',
	width: 'fit-content',
});

export interface TagLabelProps {
	value: string;
}

export const TagLabel = ({ value }: TagLabelProps) => {
	return value ? (
		<Tooltip title={value}>
			<TagContainer>
				<Copy copy={value} variant="absolute">
					<Box sx={{ display: 'flex', gap: 1, mx: 2, my: 1 }}>
						<Typography
							variant="bodySm"
							noWrap
							sx={{ fontWeight: 'bold', maxWidth: '100px' }}
						>
							{value}
						</Typography>
					</Box>
				</Copy>
			</TagContainer>
		</Tooltip>
	) : (
		<i>no value</i>
	);
};

const tagKeyRender = (key: string) => {
	function renderFunction(tags?: Array<{ tag_key: string; value: string }>) {
		if (!tags?.length) {
			return null;
		}
		const tag = tags.find((t) => t.tag_key === key);
		return tag ? <TagLabel value={tag.value} /> : null;
	}

	return renderFunction;
};

const getResourceTags = <T extends object, P extends keyof T>(
	item: T,
	tagField: P,
) => (tagField in item ? (item[tagField] as TagField[]) : null);

const findTagOfTaggedResource = <T extends object>(
	taggedResource: T,
	tagField: keyof T,
	tagKey: string,
) =>
	getResourceTags(taggedResource, tagField)?.find(
		(tag) => tag.tag_key === tagKey,
	);

const sortData = <T extends object>(
	data: T[],
	columns: Array<RJSTEntityPropertyDefinition<T>>,
	sort: TableSortOptions<T> | null,
): T[] => {
	if (!sort?.field) {
		return data;
	}

	const column = columns.find((c) => c.key === sort.key);
	if (!column) {
		return data;
	}

	const sortedData = [...data];
	const sortDirectionMultiplier = sort.direction === 'desc' ? -1 : 1;

	const { sortable, key, title, field } = column;

	if ('sortable' in column && typeof sortable === 'function') {
		sortedData.sort((a, b) => sortDirectionMultiplier * sortable(a, b));
	} else if (key.startsWith(TAG_COLUMN_PREFIX)) {
		if (title) {
			sortedData.sort((a, b) => {
				const item1tag = findTagOfTaggedResource(a, field, title);
				const item2tag = findTagOfTaggedResource(b, field, title);

				if (!item1tag && !item2tag) {
					return 0;
				}
				if (!item1tag) {
					return sortDirectionMultiplier;
				}
				if (!item2tag) {
					return -sortDirectionMultiplier;
				}

				return (
					sortDirectionMultiplier *
					(item1tag.value || '').localeCompare(item2tag.value || '')
				);
			});
		}
	} else {
		sortedData.sort((a, b) => {
			const aValue = a[sort.field];
			const bValue = b[sort.field];

			if (aValue < bValue) {
				return -sortDirectionMultiplier;
			}
			if (aValue > bValue) {
				return sortDirectionMultiplier;
			}
			return 0;
		});
	}

	return sortedData;
};

const TableRenderer = <T extends { id: number }>({
	filtered,
	selected,
	properties,
	hasUpdateActions,
	checkedState,
	changeSelected,
	data,
	rjstContext,
	onEntityClick,
	onPageChange,
	onSort,
	pagination,
	model,
	sort,
	rowKey = 'id',
}: CollectionLensRendererProps<T>) => {
	const { state: analytics } = useAnalyticsContext();
	const [cols, setColumns] = useColumns<T>(
		rjstContext.resource,
		properties,
		tagKeyRender,
	);

	const { actions, showAddTagDialog, setShowAddTagDialog, tagKeys } =
		useTagActions<T>(rjstContext, data);

	const columns = useMemo(() => {
		return cols.filter(
			(item) =>
				!item.key.startsWith('tag_column_') ||
				(tagKeys ?? []).includes(item.title),
		);
	}, [tagKeys, cols]);

	const memoizedPagination = React.useMemo(
		() => ({
			itemsPerPage: pagination?.itemsPerPage ?? DEFAULT_ITEMS_PER_PAGE,
			currentPage: pagination?.currentPage ?? 0,
			totalItems: pagination?.totalItems,
			serverSide: !!pagination?.serverSide,
		}),
		[pagination],
	);

	const sortedData = React.useMemo(() => {
		if (pagination.serverSide) {
			return filtered;
		}
		return sortData(filtered, columns, sort);
	}, [pagination.serverSide, filtered, columns, sort]);

	const order = React.useMemo(() => {
		if (sort) {
			return sort;
		}
		const sortPreferences = getFromLocalStorage<TableSortOptions<T>>(
			`${model.resource}__sort`,
		);

		const sortPref = sortPreferences ?? {
			direction: 'asc',
			...columns[0],
		};

		return sortPref;
	}, [sort, model, columns]);

	// `onSort` sets state and calls the consumer's `onChange`, so it must not run while rendering.
	// Doing so breaks under concurrent rendering: every discarded/restarted render pass would
	// re-trigger the consumer's updates (e.g. a store dispatch), which in turn restarts the render.
	//
	// It must only run once: `onSort` has a new identity on every render and `onChange` commonly
	// dispatches a sync-priority store update. That sync render skips the pending `setSort` update, so
	// without this guard the effect would see `sort` still unset, call `onSort` again, and loop.
	const hasAppliedDefaultSortRef = React.useRef(false);
	React.useEffect(() => {
		if (!sort && !hasAppliedDefaultSortRef.current) {
			hasAppliedDefaultSortRef.current = true;
			onSort?.(order);
		}
	}, [sort, order, onSort]);

	const { tagField } = rjstContext;
	const handleAddTagClose =
		tagField != null
			? (selectedTagColumns: string[] | undefined) => {
					if (!selectedTagColumns?.length) {
						setShowAddTagDialog(false);
						return;
					}

					const additionalColumns = selectedTagColumns.map(
						(key: string, index: number) => {
							return {
								title: key,
								label: `Tag: ${key}`,
								key: `${TAG_COLUMN_PREFIX}${key}`,
								selected: true,
								type: 'predefined',
								field: tagField,
								sortable: pagination.serverSide
									? `${tagField}(tag_key='${key}')/value`
									: true,
								index: index + 1 + columns.length,
								priority: '',
								render: tagKeyRender(key),
							} satisfies RJSTEntityPropertyDefinition<T>;
						},
					);
					setColumns(columns.concat(additionalColumns));
					setShowAddTagDialog(false);
				}
			: undefined;

	useEffect(() => {
		analytics.webTracker?.track('View table - columns', {
			current_url: location.origin + location.pathname,
			resource: model.resource,
			columns: Object.fromEntries(
				columns.map((col) => [col.field, col.selected]),
			),
		});

		// This analytics event should only be fired on page load,
		// so we make sure the useEffect only runs on mount.
		// eslint-disable-next-line @eslint-react/exhaustive-deps
	}, []);

	return (
		<>
			<Table
				rowKey={rowKey}
				data={sortedData}
				checkedItems={selected}
				columns={columns}
				checkedState={checkedState}
				{...(hasUpdateActions && { onCheck: changeSelected })}
				onRowClick={onEntityClick}
				onPageChange={onPageChange}
				getRowHref={rjstContext.getBaseUrl}
				sort={order}
				onSort={onSort}
				pagination={memoizedPagination}
				onColumnPreferencesChange={(updatedPreferences, changeType) => {
					setColumns(updatedPreferences);
					const columnsAnalyticsObject = Object.fromEntries(
						updatedPreferences.map((col) => [
							col.field,
							{ selected: col.selected, index: col.index },
						]),
					);
					analytics.webTracker?.track('Update table column display', {
						current_url: location.origin + location.pathname,
						resource: model.resource,
						columns: columnsAnalyticsObject,
						changeType,
					});
				}}
				actions={actions ?? []}
				onManageColumnsOpen={() => {
					analytics.webTracker?.track('Open manage columns', {
						resource: model.resource,
					});
				}}
			/>
			{showAddTagDialog &&
				tagKeys != null &&
				tagKeys.length > 0 &&
				handleAddTagClose != null && (
					<AddTagHandler
						columns={columns}
						tagKeys={tagKeys}
						onClose={handleAddTagClose}
					/>
				)}
		</>
	);
};

export const table: LensTemplate = {
	slug: 'table',
	name: 'Default table lens',
	data: {
		label: 'Table',
		format: 'table',
		renderer: TableRenderer,
		icon: faTable,
	},
};
