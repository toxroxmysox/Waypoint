/// <reference path="../pb_data/types.d.ts" />
// #608 / ADR-0029 — the approval queue is gone, so whatever is still waiting
// becomes an item: credited to its author, with its votes and codes, on its day
// and phase if they are still on the trip, else an idea in the first phase.
// The row is marked approved and points at the item (target_item).
// Nothing is dropped: suggestion_votes and trips.auto_approve_suggestions stay
// for the previous version (ADR-0030).
migrate(
	(app) => {
		let waiting = [];
		try {
			waiting = app.findRecordsByFilter(
				'suggestions',
				'status = "pending" && target_type = "new_item"',
				'created',
				0,
				0
			);
		} catch (_) {
			return;
		}

		// Nothing waiting is lost, and nothing may stop the boot: a value the
		// database refuses (a long field) is saved as it stands, and logged.
		const save = (record, from) => {
			try {
				app.save(record);
			} catch (err) {
				console.log('0092: saving unvalidated for suggestion ' + from + ': ' + err);
				app.saveNoValidate(record);
			}
		};

		const onTrip = (collection, id, tripId) => {
			if (!id) return '';
			try {
				return app.findRecordById(collection, '' + id).getString('trip') === tripId ? '' + id : '';
			} catch (_) {
				return '';
			}
		};

		for (const s of waiting) {
			const tripId = s.getString('trip');
			const author = s.getString('author');
			let p = {};
			try {
				p = JSON.parse(s.getString('payload')) || {};
			} catch (_) {}

			const day = onTrip('days', p.day, tripId);
			let phase = onTrip('phases', p.phase, tripId);
			if (!phase && !day) {
				const first = app.findRecordsByFilter('phases', 'trip = {:t}', 'order', 1, 0, {
					t: tripId
				});
				if (first.length) phase = first[0].id;
			}
			const members = (ids) =>
				(Array.isArray(ids) ? ids : []).filter(
					(id) =>
						onTrip('trip_members', id, tripId) &&
						!app.findRecordById('trip_members', id).getString('removed_at')
				);
			const types = [
				'activity',
				'meal',
				'lodging',
				'transportation',
				'flight',
				'note',
				'checklist'
			];

			const item = new Record(app.findCollectionByNameOrId('items'));
			item.set('trip', tripId);
			item.set('phase', phase);
			item.set('day', day);
			item.set('type', types.indexOf(p.type) === -1 ? 'activity' : p.type);
			item.set('title', String(p.title || 'Untitled idea'));
			for (const f of [
				'subtype',
				'description',
				'location_name',
				'location_address',
				'start_time',
				'end_time',
				'reservation_url',
				'start_tz',
				'end_tz',
				'google_place_id',
				'flight_number'
			]) {
				item.set(f, p[f] || '');
			}
			item.set('booked', p.booked === true && p.type !== 'note');
			item.set('free_cancellation', p.free_cancellation === true);
			item.set('requires_booking', p.requires_booking === true);
			item.set('cost_estimate_usd', Number(p.cost_estimate_usd) || 0);
			item.set('cost_actual_usd', Number(p.cost_actual_usd) || 0);
			item.set('location_coords', p.location_coords || null);
			// A span only on a day, and only inside the trip.
			const end = String(p.end_date || '');
			const day10 = day ? app.findRecordById('days', day).getString('date').slice(0, 10) : '';
			const tripEnd = app.findRecordById('trips', tripId).getString('end_date').slice(0, 10);
			const spans = day && end.slice(0, 10) > day10 && end.slice(0, 10) <= tripEnd;
			item.set('end_date', spans ? end : '');
			item.set('parent_item', onTrip('items', p.parent_item, tripId));
			item.set('assigned_to', members(p.assigned_to));
			item.set('not_going', members(p.not_going).indexOf(author) === -1 ? [] : [author]);
			item.set('sort_order', 0);
			item.set('created_by', author);
			item.set('status', day ? 'planned' : 'unplanned');

			save(item, s.id);

			const codes = Array.isArray(p.confirmation_codes) ? p.confirmation_codes : [];
			for (const entry of codes) {
				const value = String((entry && entry.value) || '').trim();
				if (!value) continue;
				const doc = new Record(app.findCollectionByNameOrId('documents'));
				doc.set('kind', 'code');
				doc.set('trip', tripId);
				doc.set('item', item.id);
				doc.set('code_label', String((entry && entry.label) || '').trim());
				doc.set('code_value', value);
				doc.set('uploaded_by', author);
				save(doc, s.id);
			}

			for (const gv of app.findRecordsByFilter('suggestion_votes', 'suggestion = {:s}', '', 0, 0, {
				s: s.id
			})) {
				const vote = new Record(app.findCollectionByNameOrId('votes'));
				vote.set('trip', tripId);
				vote.set('item', item.id);
				vote.set('member', gv.getString('member'));
				vote.set('value', gv.getString('value'));
				save(vote, s.id);
			}

			s.set('status', 'approved');
			s.set('target_item', item.id);
			s.set('reviewed_at', new Date().toISOString().replace('T', ' '));
			save(s, s.id);
		}
	},
	() => {
		// Items people may have since edited stay items.
	}
);
