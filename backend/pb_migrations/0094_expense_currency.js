/// <reference path="../pb_data/types.d.ts" />
// #603 / ADR-0028 — an expense can hold the amount paid in another currency.
// amount_usd stays the one dollar amount every calculation reads. It may now be
// 0, which with a local_amount means "no estimate yet".
migrate(
	(app) => {
		const col = app.findCollectionByNameOrId('expenses');
		if (col.fields.getByName('local_amount')) return;
		const usd = col.fields.getByName('amount_usd');
		usd.required = false;
		usd.min = 0;
		// In local_currency. 0 = dollars only.
		col.fields.add(new NumberField({ name: 'local_amount', min: 0 }));
		// Never USD (expenses.pb.js).
		col.fields.add(new TextField({ name: 'local_currency', max: 3, pattern: '^[A-Z]{3}$' }));
		// amount_usd came from a rate, or is still missing.
		col.fields.add(new BoolField({ name: 'dollars_estimated' }));
		// { amounts: { memberId: number } }: shares as typed, in local_currency.
		col.fields.add(new JSONField({ name: 'split_local', maxSize: 10000 }));
		app.save(col);
	},
	(app) => {
		const col = app.findCollectionByNameOrId('expenses');
		for (const name of ['local_amount', 'local_currency', 'dollars_estimated', 'split_local']) {
			col.fields.removeByName(name);
		}
		const usd = col.fields.getByName('amount_usd');
		usd.required = true;
		usd.min = 0.01;
		app.save(col);
	}
);
