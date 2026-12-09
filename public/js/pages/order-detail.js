const { createApp, ref, onMounted } = Vue;

createApp({
  setup() {
    if (!Auth.requireAuth()) return {};

    const el = document.getElementById('app');
    const orderId = el.dataset.orderId;
    const paymentResult = ref(el.dataset.paymentResult || null);

    const order = ref(null);
    const loading = ref(true);
    const paying = ref(false);
    const verifying = ref(false);

    const statusMap = {
      pending: { label: '待付款', cls: 'bg-apricot/20 text-apricot' },
      paid: { label: '已付款', cls: 'bg-sage/20 text-sage' },
      failed: { label: '付款失敗', cls: 'bg-red-100 text-red-600' },
    };

    const paymentMessages = {
      success: { text: '付款成功！感謝您的購買。', cls: 'bg-sage/10 text-sage border border-sage/20' },
      failed: { text: '付款失敗，請重試。', cls: 'bg-red-50 text-red-600 border border-red-100' },
      processing: { text: '綠界尚未確認付款，請稍後再按「查詢付款結果」。', cls: 'bg-apricot/10 text-apricot border border-apricot/20' },
      cancel: { text: '付款已取消。', cls: 'bg-apricot/10 text-apricot border border-apricot/20' },
    };

    // Submit a form POST to ECPay (top-level navigation; iframe is not allowed).
    function submitToEcpay(action, fields) {
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = action;
      Object.keys(fields).forEach(function (key) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = key;
        input.value = fields[key];
        form.appendChild(input);
      });
      document.body.appendChild(form);
      form.submit();
    }

    async function goPay() {
      if (!order.value || paying.value) return;
      paying.value = true;
      try {
        const res = await apiFetch('/api/orders/' + order.value.id + '/ecpay/checkout', { method: 'POST' });
        submitToEcpay(res.data.action, res.data.fields);
      } catch (e) {
        Notification.show((e && e.data && e.data.message) || '建立付款失敗', 'error');
        paying.value = false;
      }
    }

    // Local server cannot receive ECPay notifications, so we ask the backend to query ECPay.
    async function verifyPayment(silent) {
      if (!order.value || verifying.value) return;
      verifying.value = true;
      try {
        const res = await apiFetch('/api/orders/' + order.value.id + '/ecpay/verify', { method: 'POST' });
        order.value = res.data.order;
        if (res.data.state === 'paid') {
          paymentResult.value = 'success';
        } else if (res.data.state === 'pending') {
          paymentResult.value = 'processing';
        } else {
          paymentResult.value = 'failed';
        }
      } catch (e) {
        if (!silent || (e && e.status !== 404)) {
          Notification.show((e && e.data && e.data.message) || '查詢付款結果失敗', 'error');
        }
      } finally {
        verifying.value = false;
      }
    }

    onMounted(async function () {
      try {
        const res = await apiFetch('/api/orders/' + orderId);
        order.value = res.data;
      } catch (e) {
        Notification.show('載入訂單失敗', 'error');
      } finally {
        loading.value = false;
      }
      // Returned from ECPay (ClientBackURL): confirm the result by querying ECPay.
      if (order.value && order.value.status === 'pending' && paymentResult.value === 'check') {
        paymentResult.value = null;
        await verifyPayment(true);
      }
    });

    return { order, loading, paying, verifying, paymentResult, statusMap, paymentMessages, goPay, verifyPayment };
  }
}).mount('#app');
