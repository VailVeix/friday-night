const {test}=require('node:test');
const assert=require('node:assert/strict');
const {receiptOrder,orderTotalCents}=require('../pizza.js');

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
    restaurant:'Main Street Pizza',orderedOn:'2026-12-04',items:['Large pepperoni pizza','Margherita'],totalCents:4940
  });
});

test('receipt preview accepts an unlabeled pizzeria heading and just pizza item lines',()=>{
  assert.deepEqual(receiptOrder("Luigi's Pizzeria\n2 Cheese Pizza $10.99\n12 inch Mushroom Pizza $14.00"),{
    restaurant:"Luigi's Pizzeria",orderedOn:'',items:['Cheese Pizza','12 inch Mushroom Pizza'],totalCents:null
  });
  assert.deepEqual(receiptOrder('Large cheese pizza'),{
    restaurant:'',orderedOn:'',items:['Large cheese pizza'],totalCents:null
  });
});

test('receipt preview leaves fields empty for an unsupported format',()=>{
  assert.deepEqual(receiptOrder('Order number 8675309\nCustomer: Pizza Pete\n$15.99\n58 Pizza Road'),{
    restaurant:'',orderedOn:'',items:[],totalCents:null
  });
});

test('Domino’s receipt keeps two pizzas with the same crust and different toppings',()=>{
  const text=`Your Domino's Store: Domino's Pizza, example location

Order Details
Order #: 12345
Date: 12/4/2026 7:00PM

Quantity    Description    Amount
1
Large (14") Hand Tossed Pizza
Whole: Pepperoni, Banana Peppers, Robust Inspired Tomato Sauce, Cheese, Garlic Crust Seasoning
$14.99
1
Large (14") Hand Tossed Pizza
Whole: Jalapeno Peppers, Italian Sausage, Robust Inspired Tomato Sauce, Cheese, Garlic Crust Seasoning
$14.99
Coupon Used: Two Large Pizza
Subtotal: $29.98
Total: $33.12`;
  assert.deepEqual(receiptOrder(text),{
    restaurant:'Domino’s',
    orderedOn:'2026-12-04',
    totalCents:3312,
    items:[
      'Pepperoni, Banana Peppers — Large (14") Hand Tossed Pizza',
      'Jalapeno Peppers, Italian Sausage — Large (14") Hand Tossed Pizza'
    ]
  });
});

test('order totals use exact cents and distinguish zero, missing and invalid amounts',()=>{
  for(const [amount,cents] of [['$1,234.05',123405],['.99',99],['12.5',1250],['0',0],['',null]]){
    assert.equal(orderTotalCents(amount),cents);
  }
  for(const amount of ['-1','2.999','100000','3e2','1,3','bad']){
    assert.equal(orderTotalCents(amount),undefined);
  }
});
