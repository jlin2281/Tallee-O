from flask_cors import CORS
from flask import Flask, request, jsonify
from supabase import create_client, Client
import os
from dotenv import load_dotenv
import jwt
from functools import wraps
import phonenumbers
from email_validator import validate_email, EmailNotValidError
import re

# Load environment variables
load_dotenv()

app = Flask(__name__)
CORS(app, origins=[
    "http://localhost:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:3001"
], supports_credentials=True)

# Supabase configuration
SUPABASE_URL = os.getenv('SUPABASE_URL')
SUPABASE_KEY = os.getenv('SUPABASE_ANON_KEY')
SUPABASE_SERVICE_ROLE_KEY = os.getenv('SUPABASE_SERVICE_KEY')
JWT_SECRET = os.getenv('JWT_SECRET', 'your-secret-key-change-in-production')

# Initialize Supabase clients
supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
supabase_admin = create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

# Helper functions
def validate_username(username):
    """Validate username format and length."""
    if not username:
        return False, "Username is required"
    
    if len(username) < 3 or len(username) > 14:
        return False, "Username must be between 3 and 14 characters"
    
    if not re.match(r'^[a-zA-Z0-9_]+$', username):
        return False, "Username can only contain letters, numbers, and underscores"
    
    return True, ""

def validate_password(password):
    """Validate password requirements."""
    if not password:
        return False, "Password is required"
    
    if len(password) < 8:
        return False, "Password must be at least 8 characters"
    
    return True, ""

def validate_email_format(email):
    """Validate email format."""
    if not email:
        return True, ""  # Email is optional
    
    try:
        validate_email(email)
        return True, ""
    except EmailNotValidError as e:
        return False, str(e)

def validate_phone_number(phone):
    """Validate phone number format."""
    if not phone:
        return True, ""  # Phone is optional
    
    try:
        parsed = phonenumbers.parse(phone, None)
        if not phonenumbers.is_valid_number(parsed):
            return False, "Invalid phone number"
        return True, ""
    except phonenumbers.NumberParseException:
        return False, "Invalid phone number format"

def normalize_username(username):
    """Normalize username to lowercase."""
    return username.lower() if username else None

def normalize_email(email):
    """Normalize email to lowercase."""
    return email.lower() if email else None

def normalize_phone(phone):
    """Normalize phone number to E.164 format."""
    if not phone:
        return None
    
    try:
        parsed = phonenumbers.parse(phone, None)
        return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
    except:
        return phone  # Return as-is if parsing fails

def get_user_id_from_token():
    """Extract user ID from JWT token in Authorization header."""
    auth_header = request.headers.get('Authorization')
    if not auth_header or not auth_header.startswith('Bearer '):
        return None
    
    token = auth_header.split(' ')[1]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=['HS256'])
        return payload.get('sub')
    except jwt.ExpiredSignatureError:
        return None
    except jwt.InvalidTokenError:
        return None

def require_auth(f):
    """Decorator to require authentication."""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        user_id = get_user_id_from_token()
        if not user_id:
            return jsonify({'success': False, 'error': 'Authentication required'}), 401
        return f(user_id, *args, **kwargs)
    return decorated_function

# Authentication endpoints
@app.route('/api/auth/check-username', methods=['POST'])
def check_username():
    """Check if username is available."""
    data = request.get_json()
    username = data.get('username')
    
    if not username:
        return jsonify({'success': False, 'error': 'Username is required'}), 400
    
    # Validate username format
    is_valid, error_msg = validate_username(username)
    if not is_valid:
        return jsonify({'success': False, 'error': error_msg}), 400
    
    normalized_username = normalize_username(username)
    
    # Check if username exists in profiles table
    try:
        response = supabase.table('profiles') \
            .select('id') \
            .ilike('username', normalized_username) \
            .execute()
        
        available = len(response.data) == 0
        return jsonify({'success': True, 'available': available})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/check-email', methods=['POST'])
def check_email():
    """Check if email is available."""
    data = request.get_json()
    email = data.get('email')
    
    if not email:
        return jsonify({'success': True, 'available': True})  # Empty email is always available
    
    # Validate email format
    is_valid, error_msg = validate_email_format(email)
    if not is_valid:
        return jsonify({'success': False, 'error': error_msg}), 400
    
    normalized_email = normalize_email(email)
    
    # Check if email exists in profiles table
    try:
        response = supabase.table('profiles') \
            .select('id') \
            .ilike('email', normalized_email) \
            .execute()
        
        available = len(response.data) == 0
        return jsonify({'success': True, 'available': available})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/check-phone', methods=['POST'])
def check_phone():
    """Check if phone number is available."""
    data = request.get_json()
    phone = data.get('phone')
    
    if not phone:
        return jsonify({'success': True, 'available': True})  # Empty phone is always available
    
    # Validate phone format
    is_valid, error_msg = validate_phone_number(phone)
    if not is_valid:
        return jsonify({'success': False, 'error': error_msg}), 400
    
    normalized_phone = normalize_phone(phone)
    
    # Check if phone exists in profiles table
    try:
        response = supabase.table('profiles') \
            .select('id') \
            .eq('phone', normalized_phone) \
            .execute()
        
        available = len(response.data) == 0
        return jsonify({'success': True, 'available': available})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/signup', methods=['POST'])
def signup():
    """Create a new user account."""
    data = request.get_json()
    username = data.get('username')
    password = data.get('password')
    email = data.get('email')
    phone = data.get('phone')
    
    # Validate required fields
    if not username or not password:
        return jsonify({'success': False, 'error': 'Username and password are required'}), 400
    
    # Validate at least one of email or phone is provided
    if not email and not phone:
        return jsonify({'success': False, 'error': 'Please provide at least an email or phone number'}), 400
    
    # Validate username
    is_valid, error_msg = validate_username(username)
    if not is_valid:
        return jsonify({'success': False, 'error': error_msg}), 400
    
    # Validate password
    is_valid, error_msg = validate_password(password)
    if not is_valid:
        return jsonify({'success': False, 'error': error_msg}), 400
    
    # Validate email if provided
    if email:
        is_valid, error_msg = validate_email_format(email)
        if not is_valid:
            return jsonify({'success': False, 'error': error_msg}), 400
    
    # Validate phone if provided
    if phone:
        is_valid, error_msg = validate_phone_number(phone)
        if not is_valid:
            return jsonify({'success': False, 'error': error_msg}), 400
    
    # Normalize inputs
    normalized_username = normalize_username(username)
    normalized_email = normalize_email(email)
    normalized_phone = normalize_phone(phone)
    
    # Check username availability
    try:
        response = supabase.table('profiles') \
            .select('id') \
            .ilike('username', normalized_username) \
            .execute()
        
        if len(response.data) > 0:
            return jsonify({'success': False, 'error': 'Username is already taken'}), 400
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500
    
    # Check email availability if provided
    if normalized_email:
        try:
            response = supabase.table('profiles') \
                .select('id') \
                .ilike('email', normalized_email) \
                .execute()
            
            if len(response.data) > 0:
                return jsonify({'success': False, 'error': 'Email is already in use. Try forgot username or forgot password.'}), 400
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500
    
    # Check phone availability if provided
    if normalized_phone:
        try:
            response = supabase.table('profiles') \
                .select('id') \
                .eq('phone', normalized_phone) \
                .execute()
            
            if len(response.data) > 0:
                return jsonify({'success': False, 'error': 'Phone number is already in use. Try forgot username or forgot password.'}), 400
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500
    
    # Create user in Supabase Auth
    try:
        # Use email if provided, otherwise use phone
        auth_data = {
            'password': password,
            'email': normalized_email if normalized_email else None,
            'phone': normalized_phone if not normalized_email and normalized_phone else None,
            'email_confirm': False,  # Will send verification code
            'phone_confirm': False,  # Will send verification code
        }
        
        # Remove None values
        auth_data = {k: v for k, v in auth_data.items() if v is not None}
        
        response = supabase.auth.sign_up(auth_data)
        
        if response.user:
            # Update profile with username and phone
            profile_data = {
                'username': normalized_username,
                'phone': normalized_phone
            }
            
            # Remove None values
            profile_data = {k: v for k, v in profile_data.items() if v is not None}
            
            supabase.table('profiles') \
                .update(profile_data) \
                .eq('id', response.user.id) \
                .execute()
            
            return jsonify({'success': True, 'userId': response.user.id})
        else:
            return jsonify({'success': False, 'error': 'Failed to create user'}), 500
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/verify', methods=['POST'])
def verify():
    """Verify OTP code for email or phone."""
    data = request.get_json()
    verify_type = data.get('type')  # 'email' or 'phone'
    code = data.get('code')
    contact = data.get('contact')
    
    if not verify_type or not code or not contact:
        return jsonify({'success': False, 'error': 'Type, code, and contact are required'}), 400
    
    if verify_type not in ['email', 'phone']:
        return jsonify({'success': False, 'error': 'Type must be email or phone'}), 400
    
    try:
        if verify_type == 'email':
            response = supabase.auth.verify_otp({
                'email': contact,
                'token': code,
                'type': 'signup'
            })
        else:  # phone
            response = supabase.auth.verify_otp({
                'phone': contact,
                'token': code,
                'type': 'sms'
            })
        
        return jsonify({'success': True, 'verified': bool(response.user)})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/resend-code', methods=['POST'])
def resend_code():
    """Resend verification code."""
    data = request.get_json()
    verify_type = data.get('type')  # 'email' or 'phone'
    contact = data.get('contact')
    
    if not verify_type or not contact:
        return jsonify({'success': False, 'error': 'Type and contact are required'}), 400
    
    if verify_type not in ['email', 'phone']:
        return jsonify({'success': False, 'error': 'Type must be email or phone'}), 400
    
    try:
        if verify_type == 'email':
            response = supabase.auth.resend({
                'email': contact,
                'type': 'signup'
            })
        else:  # phone
            response = supabase.auth.resend({
                'phone': contact,
                'type': 'sms'
            })
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/login', methods=['POST'])
def login():
    """Login with username and password."""
    data = request.get_json()
    username = data.get('username')
    password = data.get('password')
    remember_me = data.get('remember_me', False)
    
    if not username or not password:
        return jsonify({'success': False, 'error': 'Username and password are required'}), 400
    
    # Normalize username
    normalized_username = normalize_username(username)
    
    # Look up email from profiles table by username
    try:
        response = supabase.table('profiles') \
            .select('email') \
            .ilike('username', normalized_username) \
            .execute()
        
        if len(response.data) == 0:
            return jsonify({'success': False, 'error': 'Incorrect username or password'}), 401
        
        email = response.data[0]['email']
        
        if not email:
            return jsonify({'success': False, 'error': 'Incorrect username or password'}), 401
        
        # Sign in with email and password
        auth_response = supabase.auth.sign_in_with_password({
            'email': email,
            'password': password
        })
        
        if auth_response.user:
            # Set session expiry based on remember_me
            session = auth_response.session
            if remember_me:
                # 30 days in seconds
                session.expires_in = 30 * 24 * 60 * 60
            
            return jsonify({
                'success': True,
                'session': {
                    'access_token': session.access_token,
                    'refresh_token': session.refresh_token,
                    'expires_in': session.expires_in,
                    'expires_at': session.expires_at
                },
                'user': {
                    'id': auth_response.user.id,
                    'email': auth_response.user.email,
                    'phone': auth_response.user.phone
                }
            })
        else:
            return jsonify({'success': False, 'error': 'Incorrect username or password'}), 401
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/forgot-password', methods=['POST'])
def forgot_password():
    """Send password reset link."""
    data = request.get_json()
    contact = data.get('contact')  # email or phone
    
    if not contact:
        return jsonify({'success': False, 'error': 'Contact is required'}), 400
    
    # Determine if contact is email or phone
    is_email = '@' in contact
    
    try:
        if is_email:
            # Send password reset email
            response = supabase.auth.reset_password_for_email(contact)
            masked_contact = contact[0] + '***' + contact[contact.find('@'):]
        else:
            # For phone, we need to use OTP
            response = supabase.auth.sign_in_with_otp({
                'phone': contact
            })
            masked_contact = contact[:4] + '***' + contact[-4:] if len(contact) > 8 else '***'
        
        return jsonify({
            'success': True,
            'maskedContact': masked_contact
        })
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/forgot-username', methods=['POST'])
def forgot_username():
    """Send username to email or phone."""
    data = request.get_json()
    contact = data.get('contact')  # email or phone
    
    if not contact:
        return jsonify({'success': False, 'error': 'Contact is required'}), 400
    
    # Determine if contact is email or phone
    is_email = '@' in contact
    
    try:
        # Look up username by email or phone
        if is_email:
            response = supabase.table('profiles') \
                .select('username') \
                .ilike('email', contact.lower()) \
                .execute()
        else:
            normalized_phone = normalize_phone(contact)
            response = supabase.table('profiles') \
                .select('username') \
                .eq('phone', normalized_phone) \
                .execute()
        
        if len(response.data) == 0:
            return jsonify({'success': False, 'error': 'No account found with that email or phone number'}), 404
        
        username = response.data[0]['username']
        masked_contact = contact[0] + '***' + contact[contact.find('@'):] if is_email else contact[:4] + '***' + contact[-4:] if len(contact) > 8 else '***'
        
        # TODO: In a real implementation, send the username via email or SMS
        # For now, we just return it in the response (in production, you would send it securely)
        
        return jsonify({
            'success': True,
            'maskedContact': masked_contact
        })
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/update-profile', methods=['PATCH'])
@require_auth
def update_profile(user_id):
    """Update user profile."""
    data = request.get_json()
    username = data.get('username')
    email = data.get('email')
    phone = data.get('phone')
    avatar_url = data.get('avatar_url')
    
    # Build update data
    update_data = {}
    
    # Validate and add username if provided
    if username is not None:
        is_valid, error_msg = validate_username(username)
        if not is_valid:
            return jsonify({'success': False, 'error': error_msg}), 400
        
        normalized_username = normalize_username(username)
        
        # Check username availability (excluding current user)
        try:
            response = supabase.table('profiles') \
                .select('id') \
                .ilike('username', normalized_username) \
                .neq('id', user_id) \
                .execute()
            
            if len(response.data) > 0:
                return jsonify({'success': False, 'error': 'Username is already taken'}), 400
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500
        
        update_data['username'] = normalized_username
    
    # Validate and add email if provided
    if email is not None:
        if email == '':
            # Allow clearing email
            update_data['email'] = None
        else:
            is_valid, error_msg = validate_email_format(email)
            if not is_valid:
                return jsonify({'success': False, 'error': error_msg}), 400
            
            normalized_email = normalize_email(email)
            
            # Check email availability (excluding current user)
            try:
                response = supabase.table('profiles') \
                    .select('id') \
                    .ilike('email', normalized_email) \
                    .neq('id', user_id) \
                    .execute()
                
                if len(response.data) > 0:
                    return jsonify({'success': False, 'error': 'Email is already in use'}), 400
            except Exception as e:
                return jsonify({'success': False, 'error': str(e)}), 500
            
            update_data['email'] = normalized_email
    
    # Validate and add phone if provided
    if phone is not None:
        if phone == '':
            # Allow clearing phone
            update_data['phone'] = None
        else:
            is_valid, error_msg = validate_phone_number(phone)
            if not is_valid:
                return jsonify({'success': False, 'error': error_msg}), 400
            
            normalized_phone = normalize_phone(phone)
            
            # Check phone availability (excluding current user)
            try:
                response = supabase.table('profiles') \
                    .select('id') \
                    .eq('phone', normalized_phone) \
                    .neq('id', user_id) \
                    .execute()
                
                if len(response.data) > 0:
                    return jsonify({'success': False, 'error': 'Phone number is already in use'}), 400
            except Exception as e:
                return jsonify({'success': False, 'error': str(e)}), 500
            
            update_data['phone'] = normalized_phone
    
    # Add avatar_url if provided
    if avatar_url is not None:
        update_data['avatar_url'] = avatar_url
    
    # If no data to update, return success
    if not update_data:
        return jsonify({'success': True})
    
    # Update profile
    try:
        response = supabase.table('profiles') \
            .update(update_data) \
            .eq('id', user_id) \
            .execute()
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/change-password', methods=['PATCH'])
@require_auth
def change_password(user_id):
    """Change user password."""
    data = request.get_json()
    current_password = data.get('currentPassword')
    new_password = data.get('newPassword')
    
    if not current_password or not new_password:
        return jsonify({'success': False, 'error': 'Current password and new password are required'}), 400
    
    # Validate new password
    is_valid, error_msg = validate_password(new_password)
    if not is_valid:
        return jsonify({'success': False, 'error': error_msg}), 400
    
    # Get user email from profile
    try:
        response = supabase.table('profiles') \
            .select('email') \
            .eq('id', user_id) \
            .execute()
        
        if len(response.data) == 0:
            return jsonify({'success': False, 'error': 'User not found'}), 404
        
        email = response.data[0]['email']
        
        if not email:
            return jsonify({'success': False, 'error': 'User does not have an email'}), 400
        
        # Verify current password by attempting to sign in
        try:
            auth_response = supabase.auth.sign_in_with_password({
                'email': email,
                'password': current_password
            })
        except Exception as e:
            return jsonify({'success': False, 'error': 'Current password is incorrect'}), 401
        
        # Update password
        supabase.auth.update_user({
            'password': new_password
        })
        
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/profile', methods=['GET'])
@require_auth
def get_profile(user_id):
    """Get user profile."""
    try:
        response = supabase.table('profiles') \
            .select('*') \
            .eq('id', user_id) \
            .execute()
        
        if len(response.data) == 0:
            return jsonify({'success': False, 'error': 'Profile not found'}), 404
        
        profile = response.data[0]
        return jsonify({'success': True, 'profile': profile})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

if __name__ == '__main__':
    app.run(debug=True, port=5000)
