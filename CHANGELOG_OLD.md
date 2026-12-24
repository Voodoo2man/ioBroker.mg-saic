# Changelog archive
## 0.3.0 (2026-11-28)

- (Voodoo2man) Reported SAIC API acceptance and success results for commands through text and boolean feedback states.

## 0.2.0 (2026-11-28)

- (Voodoo2man) Moved iSmart credentials to ioBroker's credential store; existing users must create a new Login/Password credential and re-enter their login details.

## 0.1.4 (2026-11-11)

- (Voodoo2man) Corrected command-response validation, status values, charging-field handling, vehicle ID reuse, and cloud polling intervals; removed the non-informative vehicle name state.

## 0.1.3 (2026-11-08)

- (Voodoo2man) Retry startup initialization after temporary cloud login and vehicle-list outages with bounded backoff, prevent false setting writes from triggering remote setting actions, and add the missing region labels in the Admin UI.

## 0.1.2 (2026-11-08)

- (Voodoo2man) Prevented unsafe or case-colliding API fields and vehicle IDs from creating duplicate datapoints, kept status IDs stable across field-casing changes, scheduled polling after each completed cycle while honoring queued manual refreshes, and removed an unused cloud-backend translation.
- (Voodoo2man) Replaced untrusted cloud error text with English code-based diagnostics and standardized the product title as MG/SAIC across locales.
- (Voodoo2man) Reused dynamic charging datapoints across field-name casing changes and normalized known status fields.

## 0.1.1 (2026-11-07)

- (Voodoo2man) Lowered the minimum Node.js requirement to 22.22.2.
- (Voodoo2man) Improved charging datapoint labels and units, enforced safe polling interval limits, and added manufacturer references.

## 0.1.0 (2026-11-01)

- (Voodoo2man) Reported real-time charging power in kW using the pack current and voltage.
- (Voodoo2man) Applied confirmed profile-specific charging conversions.
- (Voodoo2man) Calculated available battery energy from battery level and usable capacity.

## 0.0.4 (2026-10-24)

- (Voodoo2man) Corrected GPS coordinates.
- (Voodoo2man) Fixed incorrect datapoint values.
- (Voodoo2man) Removed duplicate and irrelevant datapoints.
- (Voodoo2man) Set min version of admin to 8.2.0, js-controller 7.2.2, node.js 24

## 0.0.3 (2026-10-21)

- (Voodoo2man) Improved release automation, updated Node.js release checks, and removed unpublished version metadata.
- (Voodoo2man) Added charging data
- (Voodoo2man) Fixed vehicle datapoint units and roles

## 0.0.2 (2026-10-20)

- (Voodoo2man) Added regional iSmart account setup, vehicle status, and supported remote controls.

## 0.0.1 (2026-10-20)

- (Voodoo2man) Initial Version