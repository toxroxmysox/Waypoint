import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// The Inbox went with the approval queue (ADR-0029). Old links and notices land
// on the trip, where its ideas are.
export const load: PageServerLoad = ({ params }) => {
	redirect(307, `/trips/${params.slug}`);
};
