import React, { useState, useEffect } from 'react';
import { createDrawerNavigator } from '@react-navigation/drawer';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer, DefaultTheme, DarkTheme as NavDarkTheme } from '@react-navigation/native';
import { TouchableOpacity, ActivityIndicator, View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../theme/ThemeContext';
import authService from '../api/authService';

import CustomDrawerContent from './CustomDrawerContent';
import LoginScreen from '../features/auth/LoginScreen';
import PlaceholderScreen from '../features/home/PlaceholderScreen';
import ProfileMenuModal from '../common/components/ProfileMenuModal';
import HeaderProfileButton from '../common/components/HeaderProfileButton';
import LuxportiaLogo from '../common/components/LuxportiaLogo';

// Two-row fixed modern app header:
// Row 1: Centered Luxportia Logo + Brand Name (with Menu / Back on left, no profile icon)
// Row 2: Screen title/label cleanly below the brand row
function StandardAppHeader({ navigation, options = {}, back, colors }) {
  const insets = useSafeAreaInsets();
  const title = options.title || '';

  const renderLeft = () => {
    if (typeof options.headerLeft === 'function') {
      return options.headerLeft({ canGoBack: Boolean(back), tintColor: colors.text });
    }
    if (back) {
      return (
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{ padding: 4 }}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
        </TouchableOpacity>
      );
    }
    return null;
  };

  return (
    <View
      style={{
        backgroundColor: colors.surface,
        paddingTop: insets.top,
      }}
    >
      {/* Row 1: Luxportia Logo dead-center of screen; Menu / Back icon overlaid on left */}
      <View
        style={{
          height: 44,
          justifyContent: 'center',
          alignItems: 'center',
          paddingTop: 2,
          position: 'relative',
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
        }}
      >
        <View
          style={{
            position: 'absolute',
            left: 14,
            top: 2,
            bottom: 0,
            justifyContent: 'center',
            zIndex: 2,
          }}
        >
          {renderLeft()}
        </View>
        <LuxportiaLogo layout="horizontal" size="sm" />
      </View>

      {/* Row 2: Screen Label center-aligned */}
      {title ? (
        <View
          style={{
            paddingHorizontal: 16,
            paddingTop: 15,
            paddingBottom: 8,
            alignItems: 'flex-start',
          }}
        >
          <Text
            numberOfLines={1}
            style={{
              fontFamily: 'Inter-Bold',
              fontSize: 15,
              letterSpacing: 1.2,
              textTransform: 'uppercase',
              color: colors.text,
              textAlign: 'left',
            }}
          >
            {title}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

// Standard screenOptions for all Stack Headers
const getStandardHeaderScreenOptions = (colors) => ({
  header: (props) => <StandardAppHeader {...props} colors={colors} />,
  headerStyle: {
    backgroundColor: colors.surface,
  },
  headerTintColor: colors.text,
  headerShadowVisible: false,
});

// Feature Screens
import CustomerMasterScreen from '../features/customermaster/CustomerMasterScreen';
import CustomerFormScreen from '../features/customermaster/CustomerFormScreen';
import ItemMasterScreen from '../features/itemmaster/ItemMasterScreen';
import ItemFormScreen from '../features/itemmaster/ItemFormScreen';
import FactoryMasterScreen from '../features/factorymaster/FactoryMasterScreen';
import FactoryFormScreen from '../features/factorymaster/FactoryFormScreen';
import ColorMasterScreen from '../features/colormaster/ColorMasterScreen';
import ColorFormScreen from '../features/colormaster/ColorFormScreen';
import CurrencyMasterScreen from '../features/currencymaster/CurrencyMasterScreen';
import CurrencyFormScreen from '../features/currencymaster/CurrencyFormScreen';
import ArchitectMasterScreen from '../features/architectmaster/ArchitectMasterScreen';
import ArchitectFormScreen from '../features/architectmaster/ArchitectFormScreen';
import OrdersListScreen from '../features/ordermanagement/OrdersListScreen';
import OrderFormScreen from '../features/ordermanagement/OrderFormScreen';
import OrderDetailScreen from '../features/ordermanagement/OrderDetailScreen';
import OrderItemFormScreen from '../features/ordermanagement/OrderItemFormScreen';
import PackingListsListScreen from '../features/packinglist/PackingListsListScreen';
import PackingListFormScreen from '../features/packinglist/PackingListFormScreen';
import CustomerPaymentsScreen from '../features/payments/CustomerPaymentsScreen';
import SelectCustomerOrderScreen from '../features/payments/SelectCustomerOrderScreen';
import CustomerPaymentFormScreen from '../features/payments/CustomerPaymentFormScreen';
import FactoryPaymentsScreen from '../features/payments/FactoryPaymentsScreen';
import SelectFactoryOrderScreen from '../features/payments/SelectFactoryOrderScreen';
import FactoryPaymentFormScreen from '../features/payments/FactoryPaymentFormScreen';
import { ContainerScreen, ContainerFormScreen } from '../features/container';
import PIExtractorScreen from '../features/piextractor/PIExtractorScreen';
import DashboardPnLScreen from '../features/dashboard/DashboardPnLScreen';
import OrderPnLDetailScreen from '../features/dashboard/OrderPnLDetailScreen';
import CashFlowReportScreen from '../features/reports/CashFlowReportScreen';
import ForexReportScreen from '../features/reports/ForexReportScreen';
import BOQPlansListScreen from '../features/boq/BOQPlansListScreen';
import NewPlanModal from '../features/boq/NewPlanModal';
import BOQPlanReviewScreen from '../features/boq/BOQPlanReviewScreen';
import PlanLineFormModal from '../features/boq/PlanLineFormModal';
import BOQMoreOptionsScreen from '../features/boq/BOQMoreOptionsScreen';
import BOQWorkspaceScreen from '../features/boq/BOQWorkspaceScreen';
import ItemLensScreen from '../features/visualsearch/ItemLensScreen';

const Drawer = createDrawerNavigator();
const DashboardStack = createNativeStackNavigator();
const ItemLensStack = createNativeStackNavigator();
const BOQStack = createNativeStackNavigator();
const ReportsStack = createNativeStackNavigator();
const ForexReportStack = createNativeStackNavigator();
const CustomerStack = createNativeStackNavigator();
const ItemStack = createNativeStackNavigator();
const FactoryStack = createNativeStackNavigator();
const OrderStack = createNativeStackNavigator();
const PackingListStack = createNativeStackNavigator();
const CustomerPaymentsStack = createNativeStackNavigator();
const FactoryPaymentsStack = createNativeStackNavigator();
const ColorStack = createNativeStackNavigator();
const CurrencyStack = createNativeStackNavigator();
const ArchitectStack = createNativeStackNavigator();
const ContainerStack = createNativeStackNavigator();

function ItemLensStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <ItemLensStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <ItemLensStack.Screen
        name="ItemLensMain"
        options={{
          title: 'Item Lens',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
        component={ItemLensScreen}
      />
    </ItemLensStack.Navigator>
  );
}

function BOQStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <BOQStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <BOQStack.Screen
        name="BOQPlansList"
        options={{
          title: 'BOQ',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      >
        {(props) => <BOQPlansListScreen {...props} user={user} />}
      </BOQStack.Screen>
      <BOQStack.Screen
        name="NewBOQPlan"
        options={{
          title: 'New Plan',
          headerBackTitle: 'Back',
        }}
      >
        {(props) => <NewPlanModal {...props} user={user} />}
      </BOQStack.Screen>
      <BOQStack.Screen
        name="BOQPlanReview"
        options={{
          headerShown: false,
        }}
      >
        {(props) => <BOQPlanReviewScreen {...props} user={user} />}
      </BOQStack.Screen>
      <BOQStack.Screen
        name="BOQPlanLineForm"
        options={{
          title: 'Add an item',
          headerBackTitle: 'Back',
        }}
        component={PlanLineFormModal}
      />
      <BOQStack.Screen
        name="BOQMoreOptions"
        options={{
          title: 'More options',
          headerBackTitle: 'Back',
        }}
        component={BOQMoreOptionsScreen}
      />
      <BOQStack.Screen
        name="BOQWorkspace"
        options={{
          headerShown: false,
        }}
        component={BOQWorkspaceScreen}
      />
      <BOQStack.Screen
        name="BOQItemForm"
        options={{
          title: 'Add Item',
          headerBackTitle: 'Back',
        }}
        component={ItemFormScreen}
      />
    </BOQStack.Navigator>
  );
}

function ReportsStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <ReportsStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <ReportsStack.Screen
        name="CashFlowReportHome"
        component={CashFlowReportScreen}
        options={{
          title: 'Cash Flow Report',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
    </ReportsStack.Navigator>
  );
}

function ForexReportStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <ForexReportStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <ForexReportStack.Screen
        name="ForexReportHome"
        component={ForexReportScreen}
        options={{
          title: 'Forex Report',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
    </ForexReportStack.Navigator>
  );
}

function DashboardStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <DashboardStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <DashboardStack.Screen
        name="DashboardPnL"
        component={DashboardPnLScreen}
        options={{
          title: 'P&L Dashboard',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <DashboardStack.Screen
        name="OrderPnLDetail"
        component={OrderPnLDetailScreen}
        options={({ route }) => ({
          title: route.params?.orderCode || 'Order P&L',
          headerBackTitle: 'Back',
        })}
      />
    </DashboardStack.Navigator>
  );
}

function FactoryStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <FactoryStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <FactoryStack.Screen
        name="FactoryMasterList"
        component={FactoryMasterScreen}
        options={{
          title: 'Factory Master',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <FactoryStack.Screen
        name="FactoryForm"
        component={FactoryFormScreen}
        options={({ route }) => ({
          title: route.params?.factory ? 'Edit Factory' : 'New Factory',
          headerBackTitle: 'Back',
        })}
      />
    </FactoryStack.Navigator>
  );
}

function ItemStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <ItemStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <ItemStack.Screen
        name="ItemMasterList"
        component={ItemMasterScreen}
        options={{
          title: 'Item Master',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <ItemStack.Screen
        name="ItemForm"
        component={ItemFormScreen}
        options={({ route }) => ({
          title: route.params?.item ? 'Edit Item' : 'Add Item',
          headerBackTitle: 'Back',
        })}
      />
    </ItemStack.Navigator>
  );
}

function CustomerStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <CustomerStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <CustomerStack.Screen
        name="CustomerMasterList"
        component={CustomerMasterScreen}
        options={{
          title: 'Customer Master',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <CustomerStack.Screen
        name="CustomerForm"
        component={CustomerFormScreen}
        options={({ route }) => ({
          title: route.params?.customer ? 'Edit Customer' : 'Add Customer',
          headerBackTitle: 'Back',
        })}
      />
    </CustomerStack.Navigator>
  );
}

function ColorStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <ColorStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <ColorStack.Screen
        name="ColorMasterList"
        component={ColorMasterScreen}
        options={{
          title: 'Color Master',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <ColorStack.Screen
        name="ColorForm"
        component={ColorFormScreen}
        options={({ route }) => ({
          title: route.params?.color ? 'Edit Color' : 'New Color',
          headerBackTitle: 'Back',
        })}
      />
      <ColorStack.Screen
        name="ColorFormScreen"
        component={ColorFormScreen}
        options={({ route }) => ({
          title: route.params?.color ? 'Edit Color' : 'New Color',
          headerBackTitle: 'Back',
        })}
      />
    </ColorStack.Navigator>
  );
}

function CurrencyStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <CurrencyStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <CurrencyStack.Screen
        name="CurrencyMasterList"
        component={CurrencyMasterScreen}
        options={{
          title: 'Currency Master',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <CurrencyStack.Screen
        name="CurrencyForm"
        component={CurrencyFormScreen}
        options={({ route }) => ({
          title: route.params?.currency ? 'Edit Currency' : 'New Currency',
          headerBackTitle: 'Back',
        })}
      />
      <CurrencyStack.Screen
        name="CurrencyFormScreen"
        component={CurrencyFormScreen}
        options={({ route }) => ({
          title: route.params?.currency ? 'Edit Currency' : 'New Currency',
          headerBackTitle: 'Back',
        })}
      />
    </CurrencyStack.Navigator>
  );
}

function ArchitectStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <ArchitectStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <ArchitectStack.Screen
        name="ArchitectMasterList"
        component={ArchitectMasterScreen}
        options={{
          title: 'Architect Master',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <ArchitectStack.Screen
        name="ArchitectForm"
        component={ArchitectFormScreen}
        options={({ route }) => ({
          title: route.params?.architect ? 'Edit Architect' : 'New Architect',
          headerBackTitle: 'Back',
        })}
      />
      <ArchitectStack.Screen
        name="ArchitectFormScreen"
        component={ArchitectFormScreen}
        options={({ route }) => ({
          title: route.params?.architect ? 'Edit Architect' : 'New Architect',
          headerBackTitle: 'Back',
        })}
      />
    </ArchitectStack.Navigator>
  );
}

function OrderStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <OrderStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <OrderStack.Screen
        name="OrdersList"
        component={OrdersListScreen}
        options={{
          title: 'Orders Management',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <OrderStack.Screen
        name="OrderForm"
        component={OrderFormScreen}
        options={{
          headerShown: false,
        }}
      />
      <OrderStack.Screen
        name="OrderDetail"
        component={OrderDetailScreen}
        options={{
          headerShown: false,
        }}
      />
      <OrderStack.Screen
        name="OrderItemForm"
        component={OrderItemFormScreen}
        options={({ route }) => ({
          title: route.params?.orderItem ? 'Edit Order Item' : 'Add Order Item',
          headerBackTitle: 'Back',
        })}
      />
    </OrderStack.Navigator>
  );
}

function PackingListStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <PackingListStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <PackingListStack.Screen
        name="PackingListsList"
        component={PackingListsListScreen}
        options={{
          title: 'Packing Lists',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <PackingListStack.Screen
        name="PackingListForm"
        component={PackingListFormScreen}
        options={{
          headerShown: false,
        }}
      />
    </PackingListStack.Navigator>
  );
}

function ContainerStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <ContainerStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <ContainerStack.Screen
        name="ContainersList"
        component={ContainerScreen}
        options={{
          title: 'Containers',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <ContainerStack.Screen
        name="ContainerForm"
        component={ContainerFormScreen}
        options={{ headerShown: false }}
      />
    </ContainerStack.Navigator>
  );
}

function CustomerPaymentsStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <CustomerPaymentsStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <CustomerPaymentsStack.Screen
        name="CustomerPaymentsList"
        component={CustomerPaymentsScreen}
        options={{
          title: 'Customer Payments',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <CustomerPaymentsStack.Screen
        name="SelectCustomerOrder"
        component={SelectCustomerOrderScreen}
        options={{
          title: 'Select Customer Order',
          headerBackTitle: 'Back',
        }}
      />
      <CustomerPaymentsStack.Screen
        name="CustomerPaymentForm"
        component={CustomerPaymentFormScreen}
        options={({ route }) => ({
          title: route.params?.isViewOnly
            ? (route.params?.payment?.PaymentCode || 'View Customer Payment')
            : 'Record Payment',
          headerBackTitle: 'Back',
        })}
      />
      <CustomerPaymentsStack.Screen
        name="CreateCustomerPayment"
        component={CustomerPaymentFormScreen}
        options={({ route }) => ({
          title: route.params?.isViewOnly
            ? (route.params?.payment?.PaymentCode || 'View Customer Payment')
            : 'Record Payment',
          headerBackTitle: 'Back',
        })}
      />
    </CustomerPaymentsStack.Navigator>
  );
}

function FactoryPaymentsStackNavigator({ navigation, user, onOpenProfile }) {
  const { colors, isDark } = useAppTheme();

  return (
    <FactoryPaymentsStack.Navigator
      screenOptions={getStandardHeaderScreenOptions(colors, isDark)}
    >
      <FactoryPaymentsStack.Screen
        name="FactoryPaymentsList"
        component={FactoryPaymentsScreen}
        options={{
          title: 'Factory Payments & Forex',
          headerLeft: () => (
            <TouchableOpacity
              onPress={() => navigation.toggleDrawer()}
              style={{ marginLeft: 0, marginRight: 16, padding: 4 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <HeaderProfileButton user={user} onPress={onOpenProfile} />
          ),
        }}
      />
      <FactoryPaymentsStack.Screen
        name="SelectFactoryOrder"
        component={SelectFactoryOrderScreen}
        options={{
          title: 'Select Factory Order',
          headerBackTitle: 'Back',
        }}
      />
      <FactoryPaymentsStack.Screen
        name="FactoryPaymentForm"
        component={FactoryPaymentFormScreen}
        options={({ route }) => ({
          title: route.params?.isViewOnly
            ? (route.params?.payment?.PaymentCode || 'View Factory Payment')
            : 'Record Remittance',
          headerBackTitle: 'Back',
        })}
      />
      <FactoryPaymentsStack.Screen
        name="CreateFactoryPayment"
        component={FactoryPaymentFormScreen}
        options={({ route }) => ({
          title: route.params?.isViewOnly
            ? (route.params?.payment?.PaymentCode || 'View Factory Payment')
            : 'Record Remittance',
          headerBackTitle: 'Back',
        })}
      />
    </FactoryPaymentsStack.Navigator>
  );
}

export default function AppNavigator() {
  const { colors, isDark, toggleTheme } = useAppTheme();
  const [currentUser, setCurrentUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isProfileModalVisible, setIsProfileModalVisible] = useState(false);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        const user = await authService.getCurrentUser();
        const isAuth = await authService.isAuthenticated();
        if (user && isAuth) {
          setCurrentUser(user);
          // Sync fresh role-rights and profile from backend
          authService.getProfile().catch((err) => {
            console.warn('[AppNavigator] Profile sync note:', err.message);
          });
        }
      } catch (err) {
        console.warn('Auth check failed:', err);
      } finally {
        setAuthChecked(true);
      }
    };
    checkAuth();

    // Subscribe to auth state updates (silent refresh expiry, login, logout)
    const unsubscribe = authService.onAuthStateChanged((user) => {
      setCurrentUser(user);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const handleLoginSuccess = (user) => {
    setCurrentUser(user);
  };

  const handleLogout = async () => {
    await authService.logout();
    setCurrentUser(null);
  };

  if (!authChecked) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: colors.background,
        }}
      >
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const navTheme = {
    ...(isDark ? NavDarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? NavDarkTheme.colors : DefaultTheme.colors),
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      primary: colors.primary,
    },
  };

  return (
    <NavigationContainer theme={navTheme}>
      {!currentUser ? (
        <LoginScreen onLoginSuccess={handleLoginSuccess} />
      ) : (
        <Drawer.Navigator
          initialRouteName="Orders"
          drawerContent={(props) => (
            <CustomDrawerContent
              {...props}
              user={currentUser}
              onLogout={handleLogout}
            />
          )}
          screenOptions={({ navigation }) => ({
            headerStyle: {
              backgroundColor: isDark ? colors.surface : colors.surface,
              elevation: 0,
              shadowOpacity: 0,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
            },
            header: (props) => <StandardAppHeader {...props} colors={colors} />,
            headerLeft: () => (
              <TouchableOpacity
                onPress={() => navigation.toggleDrawer()}
                style={{ padding: 4 }}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="menu" size={24} color={colors.text} />
              </TouchableOpacity>
            ),
            drawerStyle: {
              width: 300,
              backgroundColor: colors.drawerBg,
            },
            drawerType: 'front',
          })}
        >
          <Drawer.Screen
            name="Dashboard"
            options={{ title: 'Dashboard', headerShown: false }}
          >
            {(props) => (
              <DashboardStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="ItemLens"
            options={{ title: 'Item Lens', headerShown: false }}
          >
            {(props) => (
              <ItemLensStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="CatalogBOQ"
            options={{ title: 'BOQ', headerShown: false }}
          >
            {(props) => (
              <BOQStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="Orders"
            options={{ title: 'Orders Management', headerShown: false }}
          >
            {(props) => (
              <OrderStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="PackingList"
            options={{ title: 'Packing Lists', headerShown: false }}
          >
            {(props) => (
              <PackingListStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="Containers"
            options={{ title: 'Containers', headerShown: false }}
          >
            {(props) => (
              <ContainerStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="PIExtractor"
            options={{ title: 'PI Extractor' }}
          >
            {(props) => <PIExtractorScreen {...props} user={currentUser} />}
          </Drawer.Screen>

          <Drawer.Screen
            name="CashFlowReport"
            options={{ title: 'Cash Flow Report', headerShown: false }}
          >
            {(props) => (
              <ReportsStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="ForexReport"
            options={{ title: 'Forex Report', headerShown: false }}
          >
            {(props) => (
              <ForexReportStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="CustomerPayments"
            options={{ title: 'Customer Payments', headerShown: false }}
          >
            {(props) => (
              <CustomerPaymentsStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="FactoryPayments"
            options={{ title: 'Factory Payments & Forex', headerShown: false }}
          >
            {(props) => (
              <FactoryPaymentsStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="FactoryMaster"
            options={{ title: 'Factory Master', headerShown: false }}
          >
            {(props) => (
              <FactoryStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="ItemMaster"
            options={{ title: 'Item Master', headerShown: false }}
          >
            {(props) => (
              <ItemStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="CustomerMaster"
            options={{ title: 'Customer Master', headerShown: false }}
          >
            {(props) => (
              <CustomerStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="ColorMaster"
            options={{ title: 'Color Master', headerShown: false }}
          >
            {(props) => (
              <ColorStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="ArchitectMaster"
            options={{ title: 'Architect Master', headerShown: false }}
          >
            {(props) => (
              <ArchitectStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>

          <Drawer.Screen
            name="CurrencyMaster"
            options={{ title: 'Currency Master', headerShown: false }}
          >
            {(props) => (
              <CurrencyStackNavigator
                {...props}
                user={currentUser}
                onOpenProfile={() => setIsProfileModalVisible(true)}
              />
            )}
          </Drawer.Screen>
        </Drawer.Navigator>
      )}

      {/* User Profile Dropdown Popup (Anchored at Top-Right) */}
      <ProfileMenuModal
        visible={isProfileModalVisible}
        onClose={() => setIsProfileModalVisible(false)}
        user={currentUser}
        onLogout={handleLogout}
      />
    </NavigationContainer>
  );
}
