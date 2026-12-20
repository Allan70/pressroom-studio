export const listItem = ({id,status,createdAt,customer,fulfilment,quote,items = []}) => ({
  id, status, createdAt, name: customer?.name, city: fulfilment?.city, totalKES: quote?.totalKES,
  quantity: items.reduce((n, item) => n + item.quantity, 0),
});
export const detail = order => ({
  ...listItem(order), customer: order.customer, fulfilment: order.fulfilment, packaging: order.packaging,
  quote: order.quote, events: order.events, payment: order.payment && {method: order.payment.method, currency: order.payment.currency, amount: order.payment.amount},
  attemptStatus: order.attempt?.status, items: order.items.map(({title,quantity,color,size,preview}) => ({title,quantity,color,size,preview})),
});

export const shopSummary=({name,slug,status,listings=[]})=>({name,slug,status,listings:listings.length,published:listings.filter(l=>l.status==='published').length});
