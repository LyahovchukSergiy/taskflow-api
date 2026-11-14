import { SetMetadata } from '@nestjs/common';

/** Metadata key that marks a route or a whole controller as open without a token. */
export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Opens a route (or every route of a controller) for requests without a token.
 *
 * The global `AuthGuard` closes everything by default, so searching the code
 * for `@Public()` gives the complete list of open endpoints.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
