/// <reference path="../pb_data/types.d.ts" />
// #604 — is a budget per person or for the whole group? Empty = never answered,
// which counts as whole group (how every budget was read before).
migrate(
	(app) => {
		const col = app.findCollectionByNameOrId('trip_budgets');
		if (col.fields.getByName('basis')) return;
		col.fields.add(new SelectField({ name: 'basis', maxSelect: 1, values: ['person', 'group'] }));
		app.save(col);
	},
	(app) => {
		const col = app.findCollectionByNameOrId('trip_budgets');
		col.fields.removeByName('basis');
		app.save(col);
	}
);
