import numpy as np

def multiply_quaternions(q1, q2):
    w1, x1, y1, z1 = q1
    w2, x2, y2, z2 = q2
    return np.array([
        w1*w2 - x1*x2 - y1*y2 - z1*z2,
        w1*x2 + x1*w2 + y1*z2 - z1*y2,
        w1*y2 - x1*z2 + y1*w2 + z1*x2,
        w1*z2 + x1*y2 - y1*x2 + z1*w2
    ])

def q_from_axis_angle(axis, angle):
    axis = np.array(axis)
    axis = axis / np.linalg.norm(axis)
    w = np.cos(angle / 2)
    xyz = axis * np.sin(angle / 2)
    return np.array([w, xyz[0], xyz[1], xyz[2]]) # [w, x, y, z]

def q_to_axis_angle(q):
    w, x, y, z = q
    if w > 1.0:
        q = q / np.linalg.norm(q)
        w, x, y, z = q
    angle = 2 * np.arccos(w)
    s = np.sqrt(1 - w*w)
    if s < 0.001:
        return np.array([1, 0, 0]), 0.0
    return np.array([x/s, y/s, z/s]), angle

# Test the basis-aligned quaternion scaling with flipQ
def test_pipeline(phone_q, calib_q):
    w_c, x_c, y_c, z_c = calib_q
    calib_inv = np.array([w_c, -x_c, -y_c, -z_c])
    
    L_local = multiply_quaternions(calib_inv, phone_q)
    
    # Align to bat frame:
    # Phone local X -> Bat local X (pitch)
    # Phone local Z -> Bat local Y (twist)
    # Phone local Y -> Bat local Z (yaw)
    L_aligned = np.array([
        L_local[0],  # w
        L_local[1],  # x
        L_local[3],  # z -> bat local Y
        -L_local[2]  # -y -> bat local Z
    ])
    
    # Apply flipQ (180 degrees around X) to targetQ: targetQ = L_aligned * flipQ
    # flipQ is [0, 1, 0, 0] in [w, x, y, z] representation
    flip_q = np.array([0.0, 1.0, 0.0, 0.0])
    target_q = multiply_quaternions(L_aligned, flip_q)
    
    return target_q

# Calibration pose is pointing UP (identity quaternion)
calib_pose = np.array([1.0, 0.0, 0.0, 0.0])

print("--- CALIBRATION POSE TEST (Phone pointing UP) ---")
res = test_pipeline(calib_pose, calib_pose)
axis, angle = q_to_axis_angle(res)
print(f"Bat orientation axis: {axis}, angle: {np.degrees(angle):.2f} degrees (Should be 180 deg around X)")

print("\n--- NEUTRAL PLAYING POSE TEST (Phone pointing DOWN - 180 around X) ---")
phone_down = q_from_axis_angle([1, 0, 0], np.pi)
res = test_pipeline(phone_down, calib_pose)
axis, angle = q_to_axis_angle(res)
print(f"Bat orientation axis: {axis}, angle: {np.degrees(angle):.2f} degrees (Should be 0/Identity)")

print("\n--- TWIST WHILE POINTING DOWN TEST (Phone pointing DOWN + 10 deg local Z twist) ---")
phone_down_twist = multiply_quaternions(phone_down, q_from_axis_angle([0, 0, 1], np.radians(10)))
res = test_pipeline(phone_down_twist, calib_pose)
axis, angle = q_to_axis_angle(res)
print(f"Bat orientation axis: {axis}, angle: {np.degrees(angle):.2f} degrees (Should be 10 deg around Y)")

