const { createApp, ref, computed, watch, onMounted } = Vue;

createApp({
  setup() {
    if (!Auth.requireAuth()) return {};

    const loading = ref(true);
    const submitting = ref(false);
    const cartItems = ref([]);
    const form = ref({
      recipientName: '', recipientEmail: '', recipientAddress: '',
      deliveryMethod: 'home', isRemote: false, isUrgent: false
    });
    const errors = ref({});

    const cartTotal = computed(function () {
      return cartItems.value.reduce(function (sum, item) {
        return sum + item.product.price * item.quantity;
      }, 0);
    });

    const addressLabel = computed(function () {
      return form.value.deliveryMethod === 'cvs' ? '取貨門市' : '收件地址';
    });

    // Surcharges are home-delivery only, so drop them when switching to store pickup.
    watch(function () { return form.value.deliveryMethod; }, function (method) {
      if (method === 'cvs') {
        form.value.isRemote = false;
        form.value.isUrgent = false;
      }
    });

    const quote = ref(null);
    let quoteSeq = 0;

    const quoteFailed = ref(false);

    const quoteQuery = computed(function () {
      return new URLSearchParams({
        subtotal: cartTotal.value,
        deliveryMethod: form.value.deliveryMethod,
        isRemote: form.value.deliveryMethod === 'home' && form.value.isRemote,
        isUrgent: form.value.deliveryMethod === 'home' && form.value.isUrgent,
        address: form.value.deliveryMethod === 'home' ? form.value.recipientAddress : ''
      }).toString();
    });

    async function loadQuote() {
      const seq = ++quoteSeq;
      quote.value = null;
      quoteFailed.value = false;
      try {
        const res = await apiFetch('/api/shipping/quote?' + quoteQuery.value);
        if (seq === quoteSeq) quote.value = res.data;
      } catch (e) {
        if (seq === quoteSeq) quoteFailed.value = true;
      }
    }

    watch(quoteQuery, loadQuote);

    function validate() {
      errors.value = {};
      if (!form.value.recipientName.trim()) errors.value.recipientName = '請輸入收件人姓名';
      if (!form.value.recipientEmail.trim()) {
        errors.value.recipientEmail = '請輸入 Email';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.value.recipientEmail)) {
        errors.value.recipientEmail = 'Email 格式不正確';
      }
      if (!form.value.recipientAddress.trim()) errors.value.recipientAddress = '請輸入' + addressLabel.value;
      return Object.keys(errors.value).length === 0;
    }

    async function submitOrder() {
      if (!validate() || submitting.value) return;
      submitting.value = true;
      try {
        const res = await apiFetch('/api/orders', {
          method: 'POST',
          body: JSON.stringify(form.value)
        });
        Notification.show('訂單已建立', 'success');
        window.location.href = '/orders/' + res.data.id;
      } catch (err) {
        Notification.show(err?.data?.message || '訂單建立失敗', 'error');
      } finally {
        submitting.value = false;
      }
    }

    onMounted(async function () {
      try {
        const res = await apiFetch('/api/cart');
        cartItems.value = res.data.items;
        if (cartItems.value.length === 0) {
          window.location.href = '/cart';
          return;
        }
      } catch (e) {
        window.location.href = '/cart';
        return;
      }
      loading.value = false;
    });

    return { loading, submitting, cartItems, form, errors, cartTotal, quote, quoteFailed, loadQuote, addressLabel, submitOrder };
  }
}).mount('#app');
