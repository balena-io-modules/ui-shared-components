export interface CustomHelmetProps {
	title?: string;
	description?: string;
	properties?: { [key: string]: string };
}

/**
 * Sets the document title and meta tags from an object instead of manually writing all the HTML.
 * Relies on React 19 hoisting `<title>` and `<meta>` elements into `<head>`
 * (https://react.dev/reference/react-dom/components/title).
 * Unlike react-helmet, nested instances are not merged: render one per page.
 */
export const CustomHelmet = ({
	title,
	description,
	properties,
}: CustomHelmetProps) => {
	return (
		<>
			{title && <title>{title}</title>}
			{description && <meta name="description" content={description} />}
			{properties &&
				Object.entries(properties).map(([propertyKey, propertyValue]) => (
					<meta
						key={propertyKey}
						property={propertyKey}
						content={propertyValue}
					/>
				))}
		</>
	);
};
