import {
	Avatar,
	Box,
	Checkbox,
	Chip,
	Divider,
	FormControl,
	FormControlLabel,
	FormLabel,
	InputAdornment,
	Radio,
	RadioGroup,
	TextField,
	Tooltip,
	Typography,
	IconButton,
	Autocomplete,
	Stack,
	Switch,
	Dialog,
	DialogTitle,
	DialogContent,
	DialogActions,
	Button,
} from '@mui/material';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { VersionSelectionOptions } from './version';
import { getPreferredVersionOpts, transformVersions } from './version';
import { OsTypeSelector } from './OsTypeSelector';
import type { BuildVariant } from './VariantSelector';
import { VariantSelector } from './VariantSelector';
import type { DownloadImageFormModel } from '.';
import { faFileLines } from '@fortawesome/free-solid-svg-icons/faFileLines';
import { MUILinkWithTracking } from '../MUILinkWithTracking';
import type { DeviceType, OsVersionsByDeviceType } from './models';
import { FALLBACK_LOGO_UNKNOWN_DEVICE } from './utils';
import type { ChipProps } from '../Chip';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
	faEye,
	faEyeSlash,
	faQuestionCircle,
	faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons';
import * as semver from 'balena-semver';
import { Callout } from '../Callout';
import { getFromLocalStorage, setToLocalStorage } from '../../utils/storage';
import { NewChip } from '../NewChip';
import { useAnalyticsContext } from '../../contexts/AnalyticsContext';
import { token } from '../../utils/token';
import { Collapsible } from '../Collapsible';

const POLL_INTERVAL_DOCS =
	'https://www.balena.io/docs/reference/supervisor/bandwidth-reduction/#side-effects--warnings';
const SECURE_BOOT_AND_FULL_DISK_ENCRYPTION_DOCS =
	'https://docs.balena.io/reference/OS/secure-boot-and-full-disk-encryption/overview/';

const getCategorizedVersions = (
	deviceTypeOsVersions: OsVersionsByDeviceType,
	deviceType: DownloadImageFormModel['deviceType'],
	osType: string | null,
) => {
	const osVersions = deviceTypeOsVersions[deviceType.slug] ?? [];
	const deviceOsVersions = osType
		? osVersions.filter((osVersion) => osVersion.osType === osType)
		: osVersions;

	const selectionOpts = transformVersions(deviceOsVersions);
	const preferredSelectionOpts = getPreferredVersionOpts(selectionOpts);

	return {
		selectionOpts,
		preferredSelectionOpts,
	};
};

const lineMap: Record<string, ChipProps['color']> = {
	next: 'green',
	current: 'teal',
	sunset: 'yellow',
	outdated: 'red',
};

interface ImageFormProps {
	applicationId: number;
	releaseId?: number;
	compatibleDeviceTypes: DeviceType[] | undefined;
	osVersions: OsVersionsByDeviceType;
	osType: string | null;
	osTypes: string[];
	formElement: any;
	downloadUrl: string;
	authToken: string | undefined;
	isInitialDefault?: boolean;
	model: DownloadImageFormModel;
	hasEsrVersions?: boolean;
	onSelectedOsTypeChange: (osType: string) => void;
	// onChange needs to be passing a complete object of changes
	// since when having multipele onChange call, the subsequent ones
	// can have issues b/c of still using the original state, before the
	// previous onChange calls.
	onChange: (obj: Partial<DownloadImageFormModel>) => void;
}

export const GENERIC_X86_SLUG = 'generic-amd64';
export const GENERIC_X86_MINIMUM_SUPPORTED_SECUREBOOT_VERSION = '6.6.10';

export const ImageForm = memo(function ImageFormFunction({
	compatibleDeviceTypes,
	osVersions,
	isInitialDefault,
	osType,
	osTypes,
	hasEsrVersions,
	model,
	formElement,
	downloadUrl,
	applicationId,
	authToken,
	onSelectedOsTypeChange,
	onChange,
}: ImageFormProps) {
	const { state } = useAnalyticsContext();

	const [
		showSecureBootConfirmationDialog,
		setShowSecureBootConfirmationDialog,
	] = useState(false);
	const [dontShowSecureBootWarningAgain, setDontShowSecureBootWarningAgain] =
		useState(false);
	const [showPassword, setShowPassword] = useState(false);
	const [version, setVersion] = useState<VersionSelectionOptions | undefined>();
	const [variant, setVariant] = useState<BuildVariant>('prod');
	const [showAllVersions, setShowAllVersions] = useState(false);
	const { selectionOpts, preferredSelectionOpts } = useMemo(
		() => getCategorizedVersions(osVersions, model.deviceType, osType),
		[osVersions, model.deviceType, osType],
	);
	const versionSelectionOpts = useMemo(
		() => (showAllVersions ? selectionOpts : preferredSelectionOpts),
		[preferredSelectionOpts, selectionOpts, showAllVersions],
	);
	const showAllVersionsToggle = useMemo(
		() => preferredSelectionOpts.length < selectionOpts.length,
		[preferredSelectionOpts.length, selectionOpts.length],
	);

	const supportsSecureBoot = useMemo(() => {
		return (
			model.deviceType.slug === GENERIC_X86_SLUG &&
			semver.gte(
				osVersions[model.deviceType.slug].find(
					(v) => v.raw_version === model.version,
				)?.basedOnVersion ?? model.version,
				GENERIC_X86_MINIMUM_SUPPORTED_SECUREBOOT_VERSION,
			)
		);
	}, [model.deviceType.slug, model.version, osVersions]);

	const secureBootDontShowAgainKey = `${model.deviceType.slug}_secureboot_warning_do_not_show_again`;

	const dismissSecureBootWarning = useCallback(
		(accepted: boolean, dontShowAgain: boolean) => {
			setShowSecureBootConfirmationDialog(false);
			state.webTracker?.track(
				'Application Add Device Modal Hide Secure Boot Warning',
				{ accepted, dontShowAgain },
			);
			setDontShowSecureBootWarningAgain(false);
		},
		[state.webTracker],
	);

	const handleVariantChange = useCallback(
		(newVariant: typeof variant) => {
			setVariant(newVariant);
			const newState: Partial<DownloadImageFormModel> = {
				developmentMode: newVariant === 'dev',
			};
			// For non-unified OS releases (ones w/ separate prod & dev releases)
			// we also need to update raw version string, since it's different
			// depending on the variant selected.
			if (version?.hasPrebuiltVariants) {
				const rawVersionForVariant = version.rawVersions[newVariant];
				if (rawVersionForVariant != null) {
					newState.version = rawVersionForVariant;
				}
			}
			onChange(newState);
		},
		[onChange, version],
	);

	const handleVersionChange = useCallback(
		(ver: typeof version) => {
			ver ??=
				versionSelectionOpts.find((v) => v.isRecommended) ??
				versionSelectionOpts[0];
			const newState: Partial<DownloadImageFormModel> = {
				developmentMode: variant === 'dev',
			};
			if (ver?.hasPrebuiltVariants) {
				// For non-unified OS releases (ones w/ separate prod & dev releases)
				// we need to set the correct raw version string based on the selected variant.
				const rawVersionForVariant = ver.rawVersions[variant];
				if (!rawVersionForVariant) {
					handleVariantChange(variant === 'dev' ? 'prod' : 'dev');
					return;
				}
				newState.version = rawVersionForVariant;
			} else {
				newState.version = ver?.rawVersion;
			}
			onChange(newState);
			setVersion(ver);
		},
		[versionSelectionOpts, variant, onChange, handleVariantChange],
	);

	// TODO: Revisit this as it is clearly not using hooks as intended
	useEffect(() => {
		handleVersionChange(undefined);
		// eslint-disable-next-line @eslint-react/exhaustive-deps -- we only want to run this effect when the device type changes
	}, [model.deviceType, osType]);

	const handleShowAllVersions = (e: React.ChangeEvent<HTMLInputElement>) => {
		const isChecked = e.target.checked;
		setShowAllVersions(isChecked);

		if (isChecked || !version) {
			return;
		}

		const selectedValueIsPreferred = preferredSelectionOpts.some(
			(ver) => ver.value === version.value,
		);
		if (selectedValueIsPreferred) {
			return;
		}

		const preferred =
			preferredSelectionOpts.find((ver) => ver.isRecommended) ??
			preferredSelectionOpts[0];
		if (preferred) {
			handleVersionChange(preferred);
		}
	};

	const handleSelectedDeviceTypeChange = useCallback(
		(deviceType: DeviceType) => {
			if (model.deviceType.slug === deviceType.slug || !compatibleDeviceTypes) {
				return;
			}

			const newDeviceType = compatibleDeviceTypes.find(
				(cdt) => cdt.slug === deviceType.slug,
			);
			if (!newDeviceType) {
				return;
			}
			onChange({ deviceType: newDeviceType });
		},
		[compatibleDeviceTypes, model.deviceType.slug, onChange],
	);

	const recommendedVersion = useMemo(
		() => versionSelectionOpts.find((v) => !v.knownIssueList?.length)?.value,
		[versionSelectionOpts],
	);

	return (
		<>
			<Stack
				action={downloadUrl}
				method="post"
				component="form"
				noValidate
				autoComplete="off"
				ref={formElement}
				sx={{ gap: 3 }}
			>
				<input type="hidden" name="deviceType" value={model.deviceType.slug} />
				<input type="hidden" name="_token" value={authToken} />
				<input type="hidden" name="appId" value={applicationId} />
				<input type="hidden" name="fileType" value=".zip" />
				<input type="hidden" name="version" value={model.version} />
				<Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }}>
					{compatibleDeviceTypes && compatibleDeviceTypes.length > 1 && (
						<Autocomplete
							fullWidth
							value={model.deviceType}
							options={compatibleDeviceTypes}
							getOptionLabel={(option) => option.name}
							renderOption={(props, option) => (
								<Box component="li" {...props}>
									<Avatar
										variant="square"
										src={option.logo ?? FALLBACK_LOGO_UNKNOWN_DEVICE}
										sx={{ mr: 3, width: '20px', height: '20px' }}
									/>
									<Typography noWrap>{option.name}</Typography>
								</Box>
							)}
							renderInput={({ slotProps, ...params }) => (
								<TextField
									{...params}
									label={
										<Stack
											direction="row"
											sx={{ alignItems: 'center', gap: 1 }}
										>
											Device type
											<Tooltip title="Applications can support any devices that share the same architecture as their default device type.">
												<FontAwesomeIcon
													icon={faQuestionCircle}
													color={token('color.icon.info')}
													fontSize="1rem"
												/>
											</Tooltip>
										</Stack>
									}
									slotProps={{
										...slotProps,
										input: {
											...slotProps.input,
											startAdornment: (
												<Avatar
													variant="square"
													src={
														model.deviceType.logo ??
														FALLBACK_LOGO_UNKNOWN_DEVICE
													}
													sx={{ mr: 3, width: '20px', height: '20px' }}
												/>
											),
										},
									}}
								/>
							)}
							onChange={(_event, value) => {
								if (!value) {
									return;
								}
								handleSelectedDeviceTypeChange(value);
							}}
							disableClearable
							// TODO: consider whether there is a better solution than letting the width vary as you search
							slotProps={{
								popper: { sx: { width: 'fit-content' } },
							}}
							sx={{ flex: 1 }}
						/>
					)}
					{(!isInitialDefault || osType) &&
						hasEsrVersions &&
						model.deviceType && (
							<OsTypeSelector
								supportedOsTypes={osTypes}
								hasEsrVersions={hasEsrVersions ?? false}
								selectedOsTypeSlug={osType}
								onSelectedOsTypeChange={onSelectedOsTypeChange}
							/>
						)}
				</Stack>
				{!isInitialDefault && version && (
					<Stack
						direction="row"
						sx={{
							flexWrap: 'wrap',
							maxWidth: '100%',
							gap: 2,
							alignItems: 'center',
						}}
					>
						<Autocomplete
							fullWidth
							id="e2e-download-image-versions-list"
							value={version}
							getOptionLabel={(option) => option.value}
							isOptionEqualToValue={(option, value) =>
								option.value === value.value
							}
							options={versionSelectionOpts}
							onChange={(_event, ver) => {
								handleVersionChange(ver);
							}}
							renderOption={(props, option) => (
								<Box component="li" {...props}>
									<VersionSelectItem
										option={option}
										isRecommended={option.value === recommendedVersion}
									/>
								</Box>
							)}
							renderInput={({ slotProps, ...params }) => (
								<TextField
									{...params}
									slotProps={{
										...slotProps,
										input: {
											...slotProps.input,
											endAdornment: (
												<>
													{version.value === recommendedVersion && (
														<Chip
															sx={{ ml: 1 }}
															color="green"
															label="recommended"
														/>
													)}
													{!!version?.knownIssueList && (
														<Tooltip title={version.knownIssueList}>
															<FontAwesomeIcon
																icon={faTriangleExclamation}
																color={token('color.icon.warning')}
															/>
														</Tooltip>
													)}
													{slotProps.input.endAdornment}
												</>
											),
										},
									}}
									label="OS version"
									placeholder="Choose a version..."
								/>
							)}
							disableClearable
							sx={{ flex: 1 }}
						/>
						{showAllVersionsToggle && (
							<FormControlLabel
								control={
									<Checkbox
										id="e2e-show-all-versions-check"
										checked={showAllVersions}
										onChange={handleShowAllVersions}
									/>
								}
								label="Show outdated versions"
								// TODO: Find a better way to center the checkbox with the input only (without the label)
								sx={{ mt: 3 }}
							/>
						)}
					</Stack>
				)}
				<Divider variant="fullWidth" flexItem sx={{ borderStyle: 'dashed' }} />
				{(!isInitialDefault || !variant) && (
					<VariantSelector
						version={version}
						variant={variant}
						onVariantChange={(v) => {
							handleVariantChange(v ? 'dev' : 'prod');
						}}
					/>
				)}
				<Divider variant="fullWidth" flexItem sx={{ borderStyle: 'dashed' }} />
				<Stack>
					<FormControl>
						<FormLabel id="network-radio-buttons-group-label">
							<Typography variant="titleSm">Network</Typography>
						</FormLabel>
						<RadioGroup
							aria-labelledby="network-radio-buttons-group-label"
							value={model.network}
							name="network"
							onChange={(event) => {
								onChange({
									network: event.target
										.value as DownloadImageFormModel['network'],
								});
							}}
						>
							<FormControlLabel
								value="ethernet"
								control={<Radio />}
								label="Ethernet only"
							/>
							<FormControlLabel
								value="wifi"
								control={<Radio />}
								label="Wifi + Ethernet"
							/>
						</RadioGroup>
					</FormControl>
					{model.network === 'wifi' && (
						<Stack sx={{ gap: 3 }}>
							<TextField
								value={model.wifiSsid}
								id="device-wifi-ssid"
								slotProps={{
									htmlInput: {
										name: 'wifiSsid',
										autoComplete: 'wifiSsid-auto-complete',
									},
								}}
								onChange={(event) => {
									onChange({ wifiSsid: event.target.value });
								}}
								label="WiFi SSID"
							/>
							<TextField
								type={showPassword ? 'text' : 'password'}
								id="device-wifi-password"
								value={model.wifiKey}
								slotProps={{
									htmlInput: {
										name: 'wifiKey',
									},
									// input and htmlInput are different https://mui.com/material-ui/api/text-field/#text-field-prop-slotProps
									input: {
										endAdornment: (
											<InputAdornment position="end">
												<IconButton
													onClick={() => {
														setShowPassword((show) => !show);
													}}
													onMouseDown={(
														event: React.MouseEvent<HTMLButtonElement>,
													) => {
														event.preventDefault();
													}}
													edge="end"
												>
													{showPassword ? (
														<FontAwesomeIcon icon={faEyeSlash} />
													) : (
														<FontAwesomeIcon icon={faEye} />
													)}
												</IconButton>
											</InputAdornment>
										),
									},
								}}
								onChange={(event) => {
									onChange({ wifiKey: event.target.value });
								}}
								label="Wifi Passphrase"
							/>
						</Stack>
					)}
				</Stack>
				{supportsSecureBoot && (
					<>
						<Divider variant="fullWidth" sx={{ borderStyle: 'dashed' }} />
						<FormControl>
							<FormLabel id="secure-boot-and-full-disk-encryption-label">
								<Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
									<Typography variant="titleSm">
										Secure Boot and Full Disk Encryption
									</Typography>
									<NewChip expiryTimestamp="2026-02-01" />
								</Stack>
							</FormLabel>
							<FormControlLabel
								control={
									<Switch
										name="secureboot"
										onClick={(event) => {
											if (
												!model.secureboot &&
												!getFromLocalStorage(secureBootDontShowAgainKey)
											) {
												event.preventDefault();
												setShowSecureBootConfirmationDialog(true);
												if (state.webTracker) {
													state.webTracker.track(
														'Application Add Device Modal Show Secure Boot Warning',
													);
												}
											}
										}}
										onChange={(event) => {
											onChange({ secureboot: event.target.checked });
										}}
										checked={model.secureboot}
									/>
								}
								label={
									<Stack direction="row" sx={{ gap: 1 }}>
										<Typography>
											Enable Secure Boot and Full Disk Encryption
										</Typography>
										<MUILinkWithTracking
											eventProperties={{
												source:
													'Application Add Device Modal Secure Boot Doc Icon',
											}}
											href={SECURE_BOOT_AND_FULL_DISK_ENCRYPTION_DOCS}
											sx={{
												display: 'flex',
												alignItems: 'center',
												height: '1.5rem',
											}}
										>
											<FontAwesomeIcon icon={faFileLines} fontSize="1.15rem" />
										</MUILinkWithTracking>
									</Stack>
								}
							/>
						</FormControl>
					</>
				)}
				<Divider variant="fullWidth" sx={{ borderStyle: 'dashed' }} />
				<Collapsible
					defaultIconDirection="right"
					summary={<Typography variant="titleSm">Advanced settings</Typography>}
					details={
						<Stack sx={{ gap: 3 }}>
							<TextField
								value={model.appUpdatePollInterval}
								slotProps={{
									htmlInput: {
										name: 'appUpdatePollInterval',
										autoComplete: 'appUpdatePollInterval-auto-complete',
									},
								}}
								onChange={(event) => {
									onChange({
										appUpdatePollInterval: Number(event.target.value),
									});
								}}
								label={
									<Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
										Check for updates every X minutes{' '}
										<MUILinkWithTracking
											eventProperties={{
												source:
													'Application Add Device Modal Poll Interval Doc Icon',
											}}
											href={POLL_INTERVAL_DOCS}
											sx={{
												display: 'flex',
												alignItems: 'center',
												height: '1.5rem',
											}}
										>
											<FontAwesomeIcon icon={faFileLines} fontSize="1.15rem" />
										</MUILinkWithTracking>
									</Stack>
								}
							/>
							<TextField
								name="provisioningKeyName"
								value={model.provisioningKeyName ?? ''}
								slotProps={{
									htmlInput: {
										name: 'provisioningKeyName',
										autoComplete: 'provisioningKeyName-auto-complete',
									},
								}}
								onChange={(event) => {
									onChange({ provisioningKeyName: event.target.value });
								}}
								label="Provisioning Key name"
							/>
							<TextField
								type="date"
								value={model.provisioningKeyExpiryDate ?? ''}
								slotProps={{
									htmlInput: {
										name: 'provisioningKeyExpiryDate',
										autoComplete: 'provisioningKeyExpiryDate-auto-complete',
									},
								}}
								onChange={(event) => {
									onChange({ provisioningKeyExpiryDate: event.target.value });
								}}
								label="Provisioning Key expiring on"
							/>
						</Stack>
					}
				/>
			</Stack>
			<Dialog
				open={showSecureBootConfirmationDialog}
				onClose={() => {
					dismissSecureBootWarning(false, dontShowSecureBootWarningAgain);
				}}
			>
				<DialogTitle>Enabling Secure Boot and Full Disk Encryption</DialogTitle>
				<DialogContent>
					Enabling Secure Boot and Full Disk Encryption has important
					implications:
					<ul>
						<li>
							The image you are about to download is{' '}
							<MUILinkWithTracking
								eventProperties={{
									source:
										"Application Add Device Modal Secure Boot Warning signed with balena's main platform key Link",
								}}
								href="https://docs.balena.io/reference/OS/secure-boot-and-full-disk-encryption/overview/#keys-and-certificates-in-secure-boot"
							>
								signed with balena&apos;s main platform key
							</MUILinkWithTracking>
						</li>
						<li>
							Full Disk Encryption (FDE): All data on the disk will be encrypted
							with a unique key per device, ensuring that data extraction or
							retrieval from a powered-off device is impossible.
						</li>
						<li>
							Secure Boot: Ensures only OS images signed by balena can unlock
							the disks and access data stored on the device. Hardened Mode
							Limitations:
							<ul>
								<li>Unsigned kernel modules cannot be loaded.</li>
								<li>Boot parameters cannot be modified.</li>
								<li>
									Debugging early boot processes is practically impossible.
								</li>
							</ul>
						</li>
					</ul>
					<Typography>
						If you need to load out-of-tree kernel drivers or require a unique
						signing key,{' '}
						<MUILinkWithTracking
							eventProperties={{
								source:
									'Application Add Device Modal Secure Boot Warning Contact Us Link',
							}}
							href="mailto:sales@balena.io"
							target="_self"
						>
							contact us
						</MUILinkWithTracking>{' '}
						to discuss your specific requirements.
					</Typography>
					<Typography component="p">
						<MUILinkWithTracking
							eventProperties={{
								source:
									'Application Add Device Modal Secure Boot Warning Learn More Link',
							}}
							href="https://docs.balena.io/reference/OS/secure-boot-and-full-disk-encryption/overview/"
						>
							Learn more about Secure Boot and Full Disk Encryption.
						</MUILinkWithTracking>
					</Typography>
					<FormControlLabel
						control={
							<Checkbox
								onChange={(event) => {
									setDontShowSecureBootWarningAgain(event.target.checked);
								}}
							/>
						}
						label="Don't show me this warning again for this device type"
						sx={{ mt: 2 }}
					/>
				</DialogContent>
				<DialogActions>
					<Button
						aria-label="Go back and do not acknowledge Secure Boot and Full Disk Encryption warning"
						onClick={() => {
							dismissSecureBootWarning(false, dontShowSecureBootWarningAgain);
						}}
						variant="outlined"
						color="secondary"
					>
						Cancel
					</Button>
					<Button
						aria-label="Acknowledge Secure Boot and Full Disk Encryption warning"
						onClick={() => {
							onChange({ secureboot: true });
							if (dontShowSecureBootWarningAgain) {
								setToLocalStorage(secureBootDontShowAgainKey, true);
							}
							dismissSecureBootWarning(true, dontShowSecureBootWarningAgain);
						}}
					>
						I understand and acknowledge
					</Button>
				</DialogActions>
			</Dialog>
		</>
	);
});

// TODO: We need a better way than just copying the styling. Consider creating a component to export
const VersionSelectItem = ({
	option,
	isRecommended,
}: {
	option: {
		title: string;
		knownIssueList: string | null;
		line?: keyof typeof lineMap;
	};
	isRecommended?: boolean;
}) => {
	return (
		<Stack
			sx={{
				flexWrap: 'wrap',
				maxWidth: '100%',
				rowGap: 1,
			}}
		>
			<Typography noWrap variant="titleSm" sx={{ maxWidth: '100%' }}>
				{option.title}
				{!!option.line && (
					<Chip
						sx={{ ml: 1 }}
						label={option.line}
						color={lineMap[option.line]}
					/>
				)}
				{isRecommended && (
					<Chip sx={{ ml: 1 }} color="green" label="recommended" />
				)}
			</Typography>
			{!!option.knownIssueList && (
				<Callout severity="warning" size="sm">
					{option.knownIssueList}
				</Callout>
			)}
		</Stack>
	);
};
