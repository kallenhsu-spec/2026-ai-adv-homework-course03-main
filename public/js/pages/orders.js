const { createApp, ref, onMounted } = Vue;

createApp({
  setup() {
    if (!Auth.requireAuth()) return {};

    const orders = ref([]);
    const loading = ref(true);

    const statusMap = {
      pending: { label: '待付款', cls: 'bg-fl-blush text-[#8E0F44]' },
      paid: { label: '已付款', cls: 'bg-[#CFE5D6] text-[#1F5139]' },
      failed: { label: '付款失敗', cls: 'bg-[#F3D0D0] text-[#8A1C1C]' },
    };

    onMounted(async function () {
      try {
        const res = await apiFetch('/api/orders');
        orders.value = res.data.orders;
      } catch (e) {
        orders.value = [];
      } finally {
        loading.value = false;
      }
    });

    return { orders, loading, statusMap };
  }
}).mount('#app');
