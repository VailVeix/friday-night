const {test}=require('node:test');
const assert=require('node:assert/strict');
const {receiptOrder}=require('../pizza.js');

test('receipt preview extracts editable order fields while excluding receipt metadata',()=>{
  const text=`Grubhub
Restaurant: Main Street Pizza
Order date: 2026-12-04
Delivery to: Pizza Club
103 Pizza Avenue
Phone: 999-555-0100
pizza@example.com
1 × Large pepperoni pizza $18.00
2 x Margherita $17.50
1 × Large pepperoni pizza $18.00
1 × Garden Salad $8.00
Grubhub delivery fee $4.49
Total: $49.40`;
  assert.deepEqual(receiptOrder(text),{
    restaurant:'Main Street Pizza',orderedOn:'2026-12-04',items:['Large pepperoni pizza','Margherita']
  });
});

test('receipt preview accepts an unlabeled pizzeria heading and just pizza item lines',()=>{
  assert.deepEqual(receiptOrder("Luigi's Pizzeria\n2 Cheese Pizza $10.99\n12 inch Mushroom Pizza $14.00"),{
    restaurant:"Luigi's Pizzeria",orderedOn:'',items:['Cheese Pizza','12 inch Mushroom Pizza']
  });
  assert.deepEqual(receiptOrder('Large cheese pizza'),{
    restaurant:'',orderedOn:'',items:['Large cheese pizza']
  });
});

test('receipt preview leaves fields empty for an unsupported format',()=>{
  assert.deepEqual(receiptOrder('Order number 8675309\nCustomer: Pizza Pete\n$15.99\n58 Pizza Road'),{
    restaurant:'',orderedOn:'',items:[]
  });
});
